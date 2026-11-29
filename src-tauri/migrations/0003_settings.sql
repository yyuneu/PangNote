-- 사용자 설정과 화면 상태를 키와 값으로 저장한다.
CREATE TABLE settings (
    key    TEXT PRIMARY KEY,
    value  TEXT NOT NULL
) STRICT;
