-- 메모 목록과 독립 메모 창에서 쓰는 값이다.
-- preview, open_tasks, next_due는 doc에서 파생되며 저장할 때 같은 트랜잭션에서 갱신한다.
ALTER TABLE notes ADD COLUMN favorite   INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1));
ALTER TABLE notes ADD COLUMN color      TEXT    NOT NULL DEFAULT 'lavender'
    CHECK (color IN ('lavender', 'rose', 'butter', 'sage', 'sky', 'white'));
ALTER TABLE notes ADD COLUMN preview    TEXT    NOT NULL DEFAULT '';
ALTER TABLE notes ADD COLUMN open_tasks INTEGER NOT NULL DEFAULT 0;
ALTER TABLE notes ADD COLUMN next_due   TEXT;

CREATE INDEX idx_notes_deleted_at ON notes (deleted_at DESC) WHERE deleted_at IS NOT NULL;

-- 독립 메모 창의 위치, 크기, 항상 위 고정 여부, 열림 여부다.
-- 위치와 크기는 물리 픽셀이며 한 번도 옮기지 않은 창은 NULL이다.
CREATE TABLE note_windows (
    note_id  TEXT    PRIMARY KEY REFERENCES notes (id) ON DELETE CASCADE,
    x        INTEGER,
    y        INTEGER,
    width    INTEGER,
    height   INTEGER,
    pinned   INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    is_open  INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1))
) STRICT;
