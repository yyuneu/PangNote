-- 메모 목록에서 사용자가 정한 순서다. 작을수록 위에 놓인다. 목록을 직접 정한 순서로 볼 때만 쓴다.
-- 기존 메모는 지금 보이는 순서(최근 수정순)대로 번호를 매긴다. 메모의 내용과 수정 시각은 바꾸지 않는다.
ALTER TABLE notes ADD COLUMN position INTEGER NOT NULL DEFAULT 0;

UPDATE notes
SET position = ordered.rank
FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY updated_at DESC, id DESC) AS rank FROM notes) AS ordered
WHERE notes.id = ordered.id;
