use std::sync::{Mutex, mpsc};
use std::thread::JoinHandle;

use rusqlite::Connection;
use tokio::sync::oneshot;

use super::error::StorageError;
use super::notes::{self, Note, SaveNote, SaveResult};
use super::settings;

type Reply<T> = oneshot::Sender<Result<T, StorageError>>;

enum Request {
    CreateNote {
        reply: Reply<Note>,
    },
    SaveNote {
        input: SaveNote,
        reply: Reply<SaveResult>,
    },
    SetSetting {
        key: String,
        value: String,
        reply: Reply<()>,
    },
    Shutdown {
        reply: oneshot::Sender<()>,
    },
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

    pub async fn create_note(&self) -> Result<Note, StorageError> {
        let (reply, response) = oneshot::channel();
        self.send(Request::CreateNote { reply })?;
        response.await.map_err(|_| StorageError::WriterStopped)?
    }

    /// 트랜잭션이 COMMIT된 뒤에만 `Ok`를 반환한다.
    pub async fn save_note(&self, input: SaveNote) -> Result<SaveResult, StorageError> {
        let (reply, response) = oneshot::channel();
        self.send(Request::SaveNote { input, reply })?;
        response.await.map_err(|_| StorageError::WriterStopped)?
    }

    pub async fn set_setting(&self, key: String, value: String) -> Result<(), StorageError> {
        let (reply, response) = oneshot::channel();
        self.send(Request::SetSetting { key, value, reply })?;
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

    fn send(&self, request: Request) -> Result<(), StorageError> {
        self.sender
            .send(request)
            .map_err(|_| StorageError::WriterStopped)
    }
}

fn run(mut conn: Connection, receiver: mpsc::Receiver<Request>) {
    // 응답을 받을 쪽이 사라진 경우의 전송 실패는 무시한다. 커밋은 이미 완료된 상태다.
    for request in receiver {
        match request {
            Request::CreateNote { reply } => {
                let _ = reply.send(notes::create(&mut conn));
            }
            Request::SaveNote { input, reply } => {
                let _ = reply.send(notes::save(&mut conn, &input));
            }
            Request::SetSetting { key, value, reply } => {
                let _ = reply.send(settings::set(&conn, &key, &value));
            }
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
