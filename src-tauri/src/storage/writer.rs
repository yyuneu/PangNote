use std::sync::{Mutex, mpsc};
use std::thread::JoinHandle;

use rusqlite::Connection;
use tokio::sync::oneshot;

use super::error::StorageError;

/// 쓰기 연결에서 실행할 작업이다. 결과는 작업 안에서 요청한 쪽으로 보낸다.
type Job = Box<dyn FnOnce(&mut Connection) + Send>;

enum Request {
    Run(Job),
    Shutdown { reply: oneshot::Sender<()> },
}

/// 쓰기 연결을 소유하는 전용 스레드다. 모든 쓰기 요청을 받은 순서대로 처리한다.
pub struct Writer {
    sender: mpsc::Sender<Request>,
    handle: Mutex<Option<JoinHandle<()>>>,
}

impl Writer {
    pub fn spawn(conn: Connection) -> Result<Self, StorageError> {
        let (sender, receiver) = mpsc::channel::<Request>();
        let handle = std::thread::Builder::new()
            .name("pangnote-writer".into())
            .spawn(move || run(conn, receiver))?;
        Ok(Self {
            sender,
            handle: Mutex::new(Some(handle)),
        })
    }

    /// 쓰기 작업을 큐에 넣고 결과를 기다린다.
    ///
    /// 작업이 트랜잭션을 COMMIT한 뒤에만 `Ok`가 반환된다. 요청은 받은 순서대로 하나씩 실행된다.
    pub async fn write<T, F>(&self, job: F) -> Result<T, StorageError>
    where
        T: Send + 'static,
        F: FnOnce(&mut Connection) -> Result<T, StorageError> + Send + 'static,
    {
        let (reply, response) = oneshot::channel();
        let job: Job = Box::new(move |conn| {
            // 응답을 받을 쪽이 사라진 경우의 전송 실패는 무시한다. 커밋은 이미 완료된 상태다.
            let _ = reply.send(job(conn));
        });
        self.sender
            .send(Request::Run(job))
            .map_err(|_| StorageError::WriterStopped)?;
        response.await.map_err(|_| StorageError::WriterStopped)?
    }

    /// 대기 중인 요청을 모두 처리하고 WAL 체크포인트를 수행한 뒤 스레드를 종료한다.
    pub fn shutdown(&self) {
        let (reply, response) = oneshot::channel();
        if self.sender.send(Request::Shutdown { reply }).is_ok() {
            let _ = response.blocking_recv();
        }
        if let Ok(mut handle) = self.handle.lock()
            && let Some(handle) = handle.take()
        {
            let _ = handle.join();
        }
    }
}

fn run(mut conn: Connection, receiver: mpsc::Receiver<Request>) {
    for request in receiver {
        match request {
            Request::Run(job) => job(&mut conn),
            Request::Shutdown { reply } => {
                checkpoint(&conn);
                let _ = reply.send(());
                return;
            }
        }
    }
    // 모든 송신자가 사라진 경우에도 체크포인트를 수행한다.
    checkpoint(&conn);
}

fn checkpoint(conn: &Connection) {
    let _ = conn.query_row("PRAGMA wal_checkpoint(TRUNCATE)", [], |_| Ok(()));
}
