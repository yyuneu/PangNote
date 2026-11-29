-- 초기 빌드는 내용이 없는 메모를 블록이 없는 문서로 저장했다.
-- 편집기의 문서는 블록을 하나 이상 가져야 하므로 빈 문단 하나를 가진 문서로 바꾼다.
UPDATE notes
SET doc = '{"type":"doc","content":[{"type":"paragraph"}]}'
WHERE json_type(doc, '$.content') = 'array'
  AND json_array_length(doc, '$.content') = 0;
