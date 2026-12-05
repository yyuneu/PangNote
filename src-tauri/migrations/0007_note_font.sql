-- 메모 본문에 쓰는 글꼴의 이름이다. 값이 없으면 앱의 기본 글꼴로 보인다.
-- 메모마다 하나만 두고 문서(doc)의 노드에는 넣지 않는다. 글꼴이 PC에 없어도 이름은 지우지 않는다.
ALTER TABLE notes ADD COLUMN font_family TEXT;
