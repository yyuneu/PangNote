-- 위젯 창의 종류에 세네카 계산기를 더한다. CHECK 제약은 고칠 수 없으므로 표를 새로 만들어 옮긴다.
CREATE TABLE widget_windows_next (
    kind     TEXT    PRIMARY KEY CHECK (kind IN ('calendar', 'seneca')),
    x        INTEGER,
    y        INTEGER,
    width    INTEGER,
    height   INTEGER,
    pinned   INTEGER NOT NULL DEFAULT 0 CHECK (pinned IN (0, 1)),
    is_open  INTEGER NOT NULL DEFAULT 0 CHECK (is_open IN (0, 1))
) STRICT;

INSERT INTO widget_windows_next (kind, x, y, width, height, pinned, is_open)
SELECT kind, x, y, width, height, pinned, is_open FROM widget_windows;

DROP TABLE widget_windows;
ALTER TABLE widget_windows_next RENAME TO widget_windows;

-- 사용자가 만든 용지다. 앱에 든 용지 카탈로그와 섞지 않는다. 한 행은 용지 이름, 평량, 한 장의 두께 한 벌이다.
CREATE TABLE seneca_papers (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    maker         TEXT NOT NULL DEFAULT '',
    -- 평량이다. 단위는 g/m²다.
    gsm           REAL NOT NULL CHECK (gsm > 0),
    -- 한 장의 두께다. 단위는 마이크로미터다.
    thickness_um  REAL NOT NULL CHECK (thickness_um > 0),
    created_at    TEXT NOT NULL
) STRICT;

-- 인쇄소별 프리셋이다. 인쇄소가 쓰는 제본 보정값과 도련을 이름과 함께 보관한다. 단위는 밀리미터다.
CREATE TABLE seneca_presets (
    id            TEXT PRIMARY KEY,
    name          TEXT NOT NULL,
    allowance_mm  REAL NOT NULL CHECK (allowance_mm >= 0),
    bleed_mm      REAL NOT NULL CHECK (bleed_mm >= 0),
    created_at    TEXT NOT NULL
) STRICT;

-- 즐겨찾는 용지다. 용지와 평량의 쌍이다.
-- paper는 카탈로그 용지의 id이거나 사용자 용지를 가리키는 'custom:{id}'다. 평량이 없는 용지는 gsm이 0이다.
CREATE TABLE seneca_favorites (
    paper       TEXT NOT NULL,
    gsm         REAL NOT NULL CHECK (gsm >= 0),
    created_at  TEXT NOT NULL,
    PRIMARY KEY (paper, gsm)
) STRICT, WITHOUT ROWID;

-- 최근에 쓴 용지다. 가장 최근의 몇 개만 남긴다.
CREATE TABLE seneca_recents (
    paper    TEXT NOT NULL,
    gsm      REAL NOT NULL CHECK (gsm >= 0),
    used_at  TEXT NOT NULL,
    PRIMARY KEY (paper, gsm)
) STRICT, WITHOUT ROWID;

-- 사용자가 저장한 계산 기록이다. snapshot은 저장한 때의 입력과 결과를 담은 JSON이다.
-- 다시 불러올 때 카탈로그를 보지 않고 이 값만 쓴다. 카탈로그가 바뀌어도 기록은 바뀌지 않는다.
CREATE TABLE seneca_history (
    id          TEXT PRIMARY KEY,
    title       TEXT NOT NULL,
    spine_mm    REAL NOT NULL CHECK (spine_mm >= 0),
    snapshot    TEXT NOT NULL,
    favorite    INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    created_at  TEXT NOT NULL
) STRICT;

CREATE INDEX idx_seneca_history_created ON seneca_history (created_at);
