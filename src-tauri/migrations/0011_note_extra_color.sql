-- 나중에 더한 기본 색의 이름이다. 값이 있으면 메모는 그 색으로 보이고, 없으면 color의 기본 색으로 보인다.
-- 내 색 칸(custom_color)이 있으면 칸의 색이 먼저다.
-- color의 제약을 바꾸려면 표를 다시 만들어야 하므로, 내 색 칸을 더할 때와 같이 기존 열은 그대로 두고 열을 하나 더한다.
ALTER TABLE notes ADD COLUMN extra_color TEXT
    CHECK (extra_color IN ('whiteblue'));
