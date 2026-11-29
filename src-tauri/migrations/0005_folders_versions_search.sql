-- 폴더, 버전 기록, 검색용 본문이다.

-- 폴더다. 메모는 폴더에 하나만 속하거나 속하지 않는다.
CREATE TABLE folders (
    id          TEXT    PRIMARY KEY,
    name        TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
    color       TEXT    NOT NULL DEFAULT 'lavender'
        CHECK (color IN ('lavender', 'rose', 'butter', 'sage', 'sky', 'white')),
    position    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL
) STRICT;

-- 폴더를 지워도 메모는 지우지 않는다. 폴더가 없는 메모가 된다.
ALTER TABLE notes ADD COLUMN folder_id TEXT REFERENCES folders (id) ON DELETE SET NULL;
CREATE INDEX idx_notes_folder ON notes (folder_id) WHERE deleted_at IS NULL;

-- 검색에 쓰는 본문 전체의 글자다. doc에서 파생되며 저장할 때 같은 트랜잭션에서 갱신한다.
ALTER TABLE notes ADD COLUMN plain_text TEXT NOT NULL DEFAULT '';

-- 메모의 이전 내용이다. 메모를 완전히 지우면 함께 지운다.
CREATE TABLE note_versions (
    id          INTEGER PRIMARY KEY,
    note_id     TEXT    NOT NULL REFERENCES notes (id) ON DELETE CASCADE,
    revision    INTEGER NOT NULL,
    title       TEXT    NOT NULL,
    doc         TEXT    NOT NULL CHECK (json_valid(doc)),
    preview     TEXT    NOT NULL DEFAULT '',
    created_at  TEXT    NOT NULL
) STRICT;

CREATE INDEX idx_note_versions_note ON note_versions (note_id, id DESC);
