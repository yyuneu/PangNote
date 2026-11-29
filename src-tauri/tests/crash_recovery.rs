//! 저장 도중 프로세스를 강제 종료한 뒤의 복구를 검증한다.
//!
//! 테스트 실행 파일이 자기 자신을 자식 프로세스로 다시 실행한다. 자식은 저장을 반복하면서
//! 응답받은 리비전을 표준 출력에 기록하고, 부모는 임의의 시점에 자식을 강제 종료한 뒤
//! DB를 다시 열어 응답받은 마지막 리비전이 남아 있는지 확인한다.
//!
//! 프로세스 강제 종료는 전원 차단과 같은 조건이 아니다. 운영체제의 파일 캐시는 유지된다.

use std::io::{BufRead, BufReader, Write};
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use pangnote_lib::storage::{SaveNote, Storage};
use tauri::async_runtime::block_on;

const CHILD_DB_ENV: &str = "PANGNOTE_CRASH_DB";
const CHILD_TEST_NAME: &str = "crash_child_writer";
const ITERATIONS: u64 = 25;

/// 리비전 `revision`으로 저장되는 본문이다. 복구 후 본문과 리비전이 일치하는지 확인하는 데 사용한다.
fn doc_for(revision: i64) -> String {
    format!(r#"{{"rev":{revision},"pad":"{}"}}"#, "가".repeat(700))
}

#[derive(Default)]
struct ChildOutput {
    note_id: Option<String>,
    last_ack: i64,
}

/// 자식 프로세스로 실행될 때만 동작한다. 강제 종료될 때까지 저장을 반복한다.
#[test]
#[ignore = "crash_recovery 테스트가 자식 프로세스로 실행한다"]
fn crash_child_writer() {
    let Ok(db_path) = std::env::var(CHILD_DB_ENV) else {
        return;
    };
    let storage = Storage::open(Path::new(&db_path)).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let mut out = std::io::stdout();
    writeln!(out, "NOTE {}", note.id).unwrap();
    out.flush().unwrap();

    let mut revision = 0;
    loop {
        let saved = block_on(storage.save_note(SaveNote {
            id: note.id.clone(),
            base_revision: revision,
            title: format!("리비전 {}", revision + 1),
            doc: doc_for(revision + 1),
        }))
        .unwrap();
        revision = saved.revision;
        // 저장 성공 응답을 받은 뒤에만 기록한다.
        writeln!(out, "ACK {revision}").unwrap();
        out.flush().unwrap();
    }
}

#[test]
fn 강제_종료_후에도_응답받은_저장이_남아_있다() {
    let exe = std::env::current_exe().unwrap();
    let mut total_acked = 0;

    for iteration in 0..ITERATIONS {
        let dir = tempfile::tempdir().unwrap();
        let db_path = dir.path().join("pangnote.db");

        let mut child = Command::new(&exe)
            .args(["--ignored", "--exact", CHILD_TEST_NAME, "--nocapture"])
            .env(CHILD_DB_ENV, &db_path)
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .unwrap();

        let output = Arc::new(Mutex::new(ChildOutput::default()));
        let reader = {
            let output = Arc::clone(&output);
            let stdout = BufReader::new(child.stdout.take().unwrap());
            std::thread::spawn(move || {
                for line in stdout.lines().map_while(Result::ok) {
                    let mut output = output.lock().unwrap();
                    if let Some((_, id)) = line.rsplit_once("NOTE ") {
                        output.note_id = Some(id.trim().to_string());
                    } else if let Some((_, revision)) = line.rsplit_once("ACK ")
                        && let Ok(revision) = revision.trim().parse::<i64>()
                    {
                        output.last_ack = output.last_ack.max(revision);
                    }
                }
            })
        };

        // 저장이 시작된 것을 확인한 뒤 회차마다 다른 시점에 종료한다.
        let started = Instant::now();
        while output.lock().unwrap().last_ack == 0 {
            assert!(
                started.elapsed() < Duration::from_secs(30),
                "자식 프로세스가 저장을 시작하지 않았다"
            );
            std::thread::sleep(Duration::from_millis(1));
        }
        std::thread::sleep(Duration::from_micros(iteration * 3_700));

        child.kill().unwrap();
        child.wait().unwrap();
        reader.join().unwrap();

        let (note_id, last_ack) = {
            let output = output.lock().unwrap();
            (output.note_id.clone().unwrap(), output.last_ack)
        };
        total_acked += last_ack;

        // 손상 여부를 먼저 확인한다.
        let check = rusqlite::Connection::open(&db_path).unwrap();
        let integrity: String = check
            .query_row("PRAGMA integrity_check", [], |row| row.get(0))
            .unwrap();
        assert_eq!(integrity, "ok", "회차 {iteration}: DB 무결성 검사 실패");
        drop(check);

        let storage = Storage::open(&db_path).unwrap();
        let note = storage.get_note(&note_id).unwrap();

        assert!(
            note.revision >= last_ack,
            "회차 {iteration}: 응답받은 리비전 {last_ack}이 유실되었다 (저장된 리비전 {})",
            note.revision
        );
        assert!(
            note.revision <= last_ack + 1,
            "회차 {iteration}: 저장된 리비전 {}이 응답받은 리비전 {last_ack}보다 2 이상 크다",
            note.revision
        );
        assert_eq!(
            note.doc,
            doc_for(note.revision),
            "회차 {iteration}: 본문이 리비전과 일치하지 않는다"
        );

        // 복구된 DB에 이어서 저장할 수 있어야 한다.
        let next = block_on(storage.save_note(SaveNote {
            id: note_id,
            base_revision: note.revision,
            title: "복구 후 저장".into(),
            doc: doc_for(note.revision + 1),
        }))
        .unwrap();
        assert_eq!(next.revision, note.revision + 1);

        storage.shutdown();
    }

    println!("강제 종료 {ITERATIONS}회, 응답받은 저장 합계 {total_acked}건");
}
