-- 메모에 넣은 이미지다. 문서에는 `id`만 적고 내용은 여기에 둔다. DB 파일 하나에 들어 있어 백업과 복원에 함께 따라간다.
-- `id`는 넣은 원본 내용의 SHA-256이다. 같은 이미지를 여러 메모에 넣어도 한 번만 저장한다.
-- `data`는 저장할 모양으로 준비한 내용이다. 큰 이미지는 줄인 것이다.
-- `unused_since`는 어느 메모와 버전 기록에서도 쓰지 않는 것을 처음 확인한 시각이다. 다시 쓰이면 비운다.
CREATE TABLE images (
    id           TEXT    PRIMARY KEY NOT NULL,
    mime         TEXT    NOT NULL,
    width        INTEGER NOT NULL CHECK (width > 0),
    height       INTEGER NOT NULL CHECK (height > 0),
    data         BLOB    NOT NULL,
    created_at   TEXT    NOT NULL,
    unused_since TEXT
) STRICT;
