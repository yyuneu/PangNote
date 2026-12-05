-- 지운 메모를 완전히 지우는 시각이다. 메모를 지울 때 정하고 되돌리면 비운다.
-- 이 열이 생기기 전에 휴지통으로 옮긴 메모는 NULL로 남는다. 그 메모는 자동으로 지우지 않는다.
ALTER TABLE notes ADD COLUMN purge_at TEXT;
