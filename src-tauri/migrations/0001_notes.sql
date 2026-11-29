-- 메모 본문은 Editor JSON 문자열로 저장한다. revision은 저장할 때마다 1씩 증가한다.
CREATE TABLE notes (
    id          TEXT    PRIMARY KEY,
    title       TEXT    NOT NULL DEFAULT '',
    doc         TEXT    NOT NULL CHECK (json_valid(doc)),
    revision    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL,
    updated_at  TEXT    NOT NULL,
    deleted_at  TEXT
) STRICT;

CREATE INDEX idx_notes_updated_at ON notes (updated_at DESC) WHERE deleted_at IS NULL;
