-- 캘린더다. 일반 일정, 반복 일정의 예외, 마감일이 있는 문단의 색인, 위젯 창의 상태를 둔다.

-- 일반 일정이다. 메모의 할 일은 여기에 저장하지 않는다.
-- 반복 일정은 규칙만 저장하고 반복되는 날짜를 행으로 만들지 않는다. 조회할 때 기간에 해당하는 날짜만 계산한다.
CREATE TABLE events (
    id          TEXT    PRIMARY KEY,
    title       TEXT    NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
    description TEXT    NOT NULL DEFAULT '' CHECK (length(description) <= 2000),
    -- 일정의 날짜다. 반복 일정이면 첫 일정의 날짜다. YYYY-MM-DD 형식이다.
    date        TEXT    NOT NULL,
    -- 시작과 끝 시각이다. HH:MM 형식이며 둘 다 NULL이면 종일 일정이다.
    start_time  TEXT,
    end_time    TEXT,
    color       TEXT    NOT NULL DEFAULT 'lavender'
        CHECK (color IN ('lavender', 'rose', 'butter', 'sage', 'sky', 'white')),
    -- 연결된 메모다. 메모를 완전히 지우면 연결만 끊고 일정은 남긴다.
    note_id     TEXT    REFERENCES notes (id) ON DELETE SET NULL,
    -- 반복 규칙이다. freq가 NULL이면 반복하지 않는다.
    freq        TEXT    CHECK (freq IN ('daily', 'weekly', 'monthly', 'yearly')),
    interval    INTEGER NOT NULL DEFAULT 1 CHECK (interval BETWEEN 1 AND 999),
    -- 매주 반복하는 요일이다. 월요일이 1, 일요일이 64인 비트 합이다. 0이면 시작일의 요일이다.
    weekdays    INTEGER NOT NULL DEFAULT 0 CHECK (weekdays BETWEEN 0 AND 127),
    -- 끝나는 조건이다. 둘 다 NULL이면 계속 반복한다.
    until_date  TEXT,
    count       INTEGER CHECK (count BETWEEN 1 AND 999),
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL,
    CHECK (end_time IS NULL OR start_time IS NOT NULL),
    CHECK (until_date IS NULL OR count IS NULL)
) STRICT;

CREATE INDEX idx_events_date ON events (date);
CREATE INDEX idx_events_note ON events (note_id) WHERE note_id IS NOT NULL;

-- 반복 일정 가운데 한 번만 바꾸거나 지운 것이다. occurrence_date는 규칙이 정한 원래 날짜다.
-- 바꾸지 않은 값은 NULL이며 일정의 값을 따른다.
CREATE TABLE event_exceptions (
    event_id        TEXT    NOT NULL REFERENCES events (id) ON DELETE CASCADE,
    occurrence_date TEXT    NOT NULL,
    deleted         INTEGER NOT NULL DEFAULT 0 CHECK (deleted IN (0, 1)),
    date            TEXT,
    title           TEXT    CHECK (title IS NULL OR length(title) BETWEEN 1 AND 200),
    description     TEXT    CHECK (description IS NULL OR length(description) <= 2000),
    -- 시각을 바꿨는지 여부다. 종일로 바꾼 것(시각이 NULL)과 바꾸지 않은 것을 구분한다.
    time_changed    INTEGER NOT NULL DEFAULT 0 CHECK (time_changed IN (0, 1)),
    start_time      TEXT,
    end_time        TEXT,
    color           TEXT
        CHECK (color IS NULL OR color IN ('lavender', 'rose', 'butter', 'sage', 'sky', 'white')),
    PRIMARY KEY (event_id, occurrence_date)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_event_exceptions_date ON event_exceptions (date) WHERE date IS NOT NULL;

-- 마감일이 있는 문단의 색인이다. 메모의 doc에서 파생되며 저장할 때 같은 트랜잭션에서 갱신한다.
-- 원본은 메모의 문단이다. 캘린더는 메모 ID와 문단 ID로 그 문단을 가리킨다.
CREATE TABLE note_tasks (
    note_id   TEXT    NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    block_id  TEXT    NOT NULL,
    position  INTEGER NOT NULL,
    title     TEXT    NOT NULL,
    due       TEXT    NOT NULL,
    -- 완료 여부다. 체크박스가 아닌 문단은 NULL이다.
    checked   INTEGER CHECK (checked IS NULL OR checked IN (0, 1)),
    PRIMARY KEY (note_id, block_id)
) STRICT, WITHOUT ROWID;

CREATE INDEX idx_note_tasks_due ON note_tasks (due);

-- 메모가 아닌 위젯 창의 상태다. 종류마다 한 행이다. 위치와 크기는 물리 픽셀이며 옮긴 적이 없으면 NULL이다.
CREATE TABLE widget_windows (
    kind     TEXT    PRIMARY KEY CHECK (kind IN ('calendar')),
    x        INTEGER,
    y        INTEGER,
    width    INTEGER,
    height   INTEGER,
    pinned   INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    is_open  INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1))
) STRICT;
