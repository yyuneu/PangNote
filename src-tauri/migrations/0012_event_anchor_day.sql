-- 매월·매년 반복에서 날짜를 정하는 기준 일이다. NULL이면 첫 일정의 날짜의 일이다.
-- 31일에 시작한 매월 반복을 2월 28일부터 "이 일정과 이후"로 고치면 새 반복의 첫 일정은 28일이지만,
-- 3월부터는 다시 31일(짧은 달은 마지막 날)이어야 한다. 그때 31을 남긴다. 29일보다 이른 날은 줄어들지 않는다.
ALTER TABLE events ADD COLUMN anchor_day INTEGER CHECK (anchor_day BETWEEN 29 AND 31);
