//! 저장 한 건에 걸리는 시간을 실제 SQLite 파일로 측정한다.
//!
//! 기본 테스트 실행에는 포함되지 않는다. 다음 명령으로 실행한다.
//!
//! ```text
//! cargo test --release --test commit_bench -- --ignored --nocapture
//! ```

use std::time::{Duration, Instant};

use pangnote_lib::storage::{SaveNote, Storage};
use tauri::async_runtime::block_on;

struct Stats {
    count: usize,
    mean: f64,
    p50: f64,
    p95: f64,
    p99: f64,
    max: f64,
}

fn stats(mut samples: Vec<Duration>) -> Stats {
    samples.sort();
    let ms = |d: Duration| d.as_secs_f64() * 1000.0;
    let at = |q: f64| ms(samples[((samples.len() - 1) as f64 * q).round() as usize]);
    Stats {
        count: samples.len(),
        mean: samples.iter().copied().map(ms).sum::<f64>() / samples.len() as f64,
        p50: at(0.50),
        p95: at(0.95),
        p99: at(0.99),
        max: ms(*samples.last().unwrap()),
    }
}

fn print_row(label: &str, s: &Stats) {
    println!(
        "{label:<28} n={:<4} mean={:>7.2} p50={:>7.2} p95={:>7.2} p99={:>7.2} max={:>7.2}  (ms)",
        s.count, s.mean, s.p50, s.p95, s.p99, s.max
    );
}

/// 지정한 크기에 가까운 JSON 본문을 만든다. 저장할 때마다 내용이 달라지도록 순번을 넣는다.
fn doc_of_size(bytes: usize, seq: usize) -> String {
    let filler = "메모 본문 ".repeat(bytes / 14 + 1);
    let mut end = bytes.min(filler.len());
    while !filler.is_char_boundary(end) {
        end -= 1;
    }
    format!(r#"{{"seq":{seq},"text":"{}"}}"#, &filler[..end])
}

/// Writer 스레드를 거치는 저장 요청의 왕복 시간을 측정한다.
fn bench_storage(doc_bytes: usize, iterations: usize) -> Stats {
    let dir = tempfile::tempdir().unwrap();
    let storage = Storage::open(&dir.path().join("bench.db")).unwrap();
    let note = block_on(storage.create_note(None)).unwrap();
    let mut samples = Vec::with_capacity(iterations);

    for seq in 0..iterations {
        let doc = doc_of_size(doc_bytes, seq);
        let started = Instant::now();
        block_on(storage.save_note(SaveNote {
            id: note.id.clone(),
            base_revision: seq as i64,
            title: "측정".into(),
            doc,
        }))
        .unwrap();
        samples.push(started.elapsed());
    }

    storage.shutdown();
    stats(samples)
}

/// `synchronous` 설정에 따른 커밋 시간의 차이를 같은 스키마로 비교한다.
fn bench_synchronous(mode: &str, doc_bytes: usize, iterations: usize) -> Stats {
    let dir = tempfile::tempdir().unwrap();
    let conn = rusqlite::Connection::open(dir.path().join("sync.db")).unwrap();
    conn.pragma_update(None, "journal_mode", "WAL").unwrap();
    conn.pragma_update(None, "synchronous", mode).unwrap();
    conn.execute_batch("CREATE TABLE t (id INTEGER PRIMARY KEY, doc TEXT NOT NULL) STRICT;")
        .unwrap();
    conn.execute("INSERT INTO t (id, doc) VALUES (1, '{}')", [])
        .unwrap();
    let mut samples = Vec::with_capacity(iterations);

    for seq in 0..iterations {
        let doc = doc_of_size(doc_bytes, seq);
        let started = Instant::now();
        conn.execute("UPDATE t SET doc = ?1 WHERE id = 1", [&doc])
            .unwrap();
        samples.push(started.elapsed());
    }
    stats(samples)
}

#[test]
#[ignore = "측정용이다. --ignored --nocapture로 실행한다"]
fn 저장_한_건의_소요_시간을_측정한다() {
    println!();
    println!("== Storage::save_note (synchronous = FULL, Writer 스레드 경유) ==");
    for (label, bytes, iterations) in [
        ("본문 1 KB", 1_000, 300),
        ("본문 10 KB", 10_000, 300),
        ("본문 100 KB", 100_000, 200),
        ("본문 1 MB", 1_000_000, 100),
    ] {
        print_row(label, &bench_storage(bytes, iterations));
    }

    println!();
    println!("== synchronous 설정 비교 (본문 10 KB, 단일 UPDATE 커밋) ==");
    for mode in ["FULL", "NORMAL", "OFF"] {
        print_row(
            &format!("synchronous = {mode}"),
            &bench_synchronous(mode, 10_000, 300),
        );
    }
    println!();
}
