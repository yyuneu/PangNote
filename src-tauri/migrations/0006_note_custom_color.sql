-- 사용자가 만든 색을 담는 칸의 이름이다. 값이 있으면 메모는 그 칸의 색으로 보이고, 없으면 color의 기본 색으로 보인다.
-- color의 제약을 바꾸려면 표를 다시 만들어야 하므로, 기존 열은 그대로 두고 열을 하나 더한다.
ALTER TABLE notes ADD COLUMN custom_color TEXT
    CHECK (custom_color IN ('custom1', 'custom2', 'custom3', 'custom4', 'custom5', 'custom6'));
