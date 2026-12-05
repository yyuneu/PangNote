/**
 * 세네카 계산기의 용지 카탈로그다. 용지와 평량마다 한 장의 두께를 출처와 함께 싣는다.
 *
 * 싣는 규칙은 다음과 같다.
 * - 출처의 원문을 직접 열어 확인한 값만 싣는다. 확인한 날은 `CATALOG_CHECKED`다.
 * - 출처마다 값이 다르면 모두 싣는다. 평균을 내거나 하나로 합치지 않는다.
 * - 기본값은 제지사가 공개한 값을 먼저 쓰고, 없으면 공식 유통사, 그다음 인쇄소의 값을 쓴다.
 * - 두께를 확인하지 못한 용지와 평량은 값 없이 싣는다. 사용자가 두께를 직접 넣어야 계산한다.
 * - 출처에 없는 평량을 지어내지 않는다.
 *
 * 사용자가 넣은 두께와 사용자 지정 용지는 여기에 섞지 않고 따로 보관한다.
 * 내용을 고치면 `CATALOG_VERSION`을 올린다.
 */

export const CATALOG_VERSION = 1;
/** 출처의 원문을 확인한 날이다. */
export const CATALOG_CHECKED = "2026-12-06";

export type PaperCategory = "general" | "coated" | "fine" | "bulk" | "special";

export const CATEGORIES: { value: PaperCategory; label: string }[] = [
  { value: "general", label: "일반지" },
  { value: "coated", label: "코팅지" },
  { value: "fine", label: "고급지" },
  { value: "bulk", label: "벌크지" },
  { value: "special", label: "특수지" },
];

/** 값을 낸 곳의 종류다. 앞에 있을수록 기본값으로 먼저 쓴다. */
export type SourceKind = "manufacturer" | "distributor" | "printer";

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  manufacturer: "제지사 공개값",
  distributor: "유통사 공개값",
  printer: "인쇄소 참고값",
};

const KIND_RANK: Record<SourceKind, number> = { manufacturer: 0, distributor: 1, printer: 2 };

export interface CatalogSource {
  id: string;
  name: string;
  kind: SourceKind;
  url: string;
}

/**
 * 출처의 목록이다. 같은 종류 안에서는 앞에 있는 출처를 기본값으로 먼저 쓴다.
 * 인쇄소 가운데 프파를 앞에 둔다. 용지와 색상별로 값을 나누어 싣고, 아트지와 스노우지의 값이 제지사 물성표와 맞기 때문이다.
 */
export const SOURCES = [
  {
    id: "moorimArt",
    name: "무림페이퍼 네오스타아트 물성표",
    kind: "manufacturer",
    url: "https://neoforet.co.kr/resources/static/common/catalog/contactus/art/neostar_art.pdf",
  },
  {
    id: "moorimSnow",
    name: "무림페이퍼 네오스타스노우화이트 물성표",
    kind: "manufacturer",
    url: "https://neoforet.co.kr/resources/static/common/catalog/contactus/art/neostar_snowwhite.pdf",
  },
  {
    id: "jeonju",
    name: "전주페이퍼 출판용지 제품표",
    kind: "manufacturer",
    url: "https://www.jeonjupaper.com/publicationpaper",
  },
  {
    id: "doosung",
    name: "두성종이 반누보 상품 구성표",
    kind: "distributor",
    url: "https://www.doosungpaper.co.kr/goods/goods_view.php?goodsNo=1000000173",
  },
  { id: "pfa", name: "프파 용지 안내", kind: "printer", url: "https://pfa.co.kr/guide/paper" },
  {
    id: "wowpress",
    name: "와우프레스 용지 평량",
    kind: "printer",
    url: "https://wowpress.co.kr/wow2.0/w_guide/doc/g1_4.html",
  },
  {
    id: "sodaWeight",
    name: "소다프린트 용지평량/두께",
    kind: "printer",
    url: "https://www.sodaprint.kr/sub_html/pop_guide.php?cate_code=16270110",
  },
  {
    id: "sodaSpine",
    name: "소다프린트 책등높이계산법",
    kind: "printer",
    url: "https://www.sodaprint.kr/sub_html/pop_guide.php?cate_code=16270112",
  },
  {
    id: "printallday",
    name: "프린트올데이 지종별 종이 두께",
    kind: "printer",
    url: "https://printallday.com/create-a-paperback-cover/",
  },
] as const satisfies readonly CatalogSource[];

export type SourceId = (typeof SOURCES)[number]["id"];

const SOURCE_ORDER = new Map<string, number>(SOURCES.map((source, index) => [source.id, index]));
const SOURCE_BY_ID = new Map<string, CatalogSource>(SOURCES.map((source) => [source.id, source]));

export function sourceOf(id: SourceId): CatalogSource {
  return SOURCE_BY_ID.get(id) as CatalogSource;
}

/**
 * 기준으로 고를 수 있는 인쇄소다. 고르면 그 인쇄소가 낸 두께를 기본값으로 먼저 쓴다.
 * 제본 보정과 도련은 인쇄소의 안내문에서 확인한 것만 적는다. 확인하지 못했으면 `null`이며 그 값은 바꾸지 않는다.
 */
export interface PrinterBasis {
  id: string;
  name: string;
  /** 이 인쇄소가 낸 두께의 출처다. 앞에 있는 출처를 먼저 쓴다. */
  sources: readonly SourceId[];
  /** 책등에 더하라고 안내한 여유다. 단위는 밀리미터다. */
  allowanceMm: number | null;
  /** 네 변에 주라고 안내한 도련이다. 단위는 밀리미터다. */
  bleedMm: number | null;
  /** 보정과 도련을 확인한 주소다. 확인하지 못했으면 `null`이다. */
  guideUrl: string | null;
}

export const PRINTERS: readonly PrinterBasis[] = [
  { id: "pfa", name: "프파", sources: ["pfa"], allowanceMm: null, bleedMm: null, guideUrl: null },
  { id: "wowpress", name: "와우프레스", sources: ["wowpress"], allowanceMm: null, bleedMm: null, guideUrl: null },
  {
    id: "sodaprint",
    name: "소다프린트",
    // 책등을 구할 때 쓰라고 낸 표가 먼저다. 그 표에 없는 평량은 용지 평량 표의 값이다.
    sources: ["sodaSpine", "sodaWeight"],
    allowanceMm: 0.5,
    bleedMm: null,
    guideUrl: "https://www.sodaprint.kr/sub_html/pop_guide.php?cate_code=16270112",
  },
  {
    id: "printallday",
    name: "프린트올데이",
    sources: ["printallday"],
    allowanceMm: 0.5,
    bleedMm: 4,
    guideUrl: "https://printallday.com/create-a-paperback-cover/",
  },
];

export function findPrinter(id: string | null): PrinterBasis | null {
  return PRINTERS.find((printer) => printer.id === id) ?? null;
}

/** 출처 한 곳이 낸 두께다. */
export interface ThicknessValue {
  source: SourceId;
  /** 한 장의 두께다. 단위는 마이크로미터다. */
  um: number;
  /** 출처가 함께 적은 허용 오차다. 단위는 마이크로미터다. */
  tolerance?: number;
  /** 이 값을 확인한 주소다. 없으면 출처의 주소다. */
  url?: string;
  /** 값이 의심스러운 까닭이다. 있으면 기본값으로 쓰지 않는다. */
  doubt?: string;
}

export interface CatalogWeight {
  /** 평량이다. 단위는 g/m²다. */
  gsm: number;
  /** 출처별 두께다. 비어 있으면 두께를 확인하지 못한 평량이다. */
  values: ThicknessValue[];
}

export interface CatalogPaper {
  id: string;
  name: string;
  /** 제지사 또는 공급사다. 지종 이름이거나 확인하지 못했으면 `null`이다. */
  maker: string | null;
  /** 제지사의 제품 이름이다. 용지 이름과 같거나 확인하지 못했으면 `null`이다. */
  line: string | null;
  category: PaperCategory;
  /** 찾을 때 함께 보는 다른 이름이다. */
  aliases: string[];
  /** 값을 읽을 때 알아야 하는 점이다. */
  note: string | null;
  /** 평량이다. 가벼운 것부터다. 비어 있으면 평량과 두께를 모두 확인하지 못한 용지다. */
  weights: CatalogWeight[];
}

type Extra = Pick<ThicknessValue, "tolerance" | "doubt">;

function value(source: SourceId, um: number, extra: Extra = {}): ThicknessValue {
  return { source, um, ...extra };
}

/** 프파의 값이다. 용지마다 안내 주소가 다르다. */
function pfa(kind: number, um: number, extra: Extra = {}): ThicknessValue {
  return { source: "pfa", um, url: `https://pfa.co.kr/guide/paper?kind=${kind}`, ...extra };
}

function weight(gsm: number, ...values: ThicknessValue[]): CatalogWeight {
  return { gsm, values };
}

/** 한 출처의 값만 있는 평량을 한꺼번에 만든다. `[평량, 두께]`의 목록이다. */
function single(make: (um: number) => ThicknessValue, rows: [number, number][]): CatalogWeight[] {
  return rows.map(([gsm, um]) => weight(gsm, make(um)));
}

const NOTE_GENERIC = "제품이 아닌 지종의 이름이에요. 제지사와 제품에 따라 두께가 달라요.";
const NOTE_PFA_ONLY = "두께의 출처가 인쇄소 한 곳뿐이에요.";
const NOTE_PFA_RATIO = "두께의 출처가 인쇄소 한 곳뿐이고, 평량에 일정한 수를 곱한 값과 같아 환산값일 수 있어요.";
const NOTE_UNVERIFIED = "두께를 적은 출처를 확인하지 못했어요. 두께를 직접 입력해 주세요.";

const ART = 4;
const RENDEZVOUS = 18;
const SNOW = 25;
const MOJO = 27;
const ARTE = 47;
const NEWPLUS = 54;
const VENT_NOUVEAU = 67;
const LEATHACK = 68;
const STARDREAM = 72;
const ENSEMBLE = 73;
const MONTBLANC = 74;
const MARSHMALLOW = 77;
const TINTORETTO = 89;
const MAJESTIC = 112;

/** 랑데뷰 내츄럴과 울트라화이트의 평량이다. 프파는 두 색을 같은 값으로 싣고, 소다프린트는 색을 나누지 않는다. */
function rendezvousWeights(): CatalogWeight[] {
  return [
    weight(105, pfa(RENDEZVOUS, 147), value("sodaSpine", 143)),
    weight(130, pfa(RENDEZVOUS, 180), value("sodaSpine", 170)),
    weight(160, pfa(RENDEZVOUS, 220), value("sodaSpine", 216)),
    weight(190, pfa(RENDEZVOUS, 260)),
    weight(210, pfa(RENDEZVOUS, 288)),
    weight(240, pfa(RENDEZVOUS, 332)),
    weight(310, pfa(RENDEZVOUS, 430)),
  ];
}

export const PAPERS: CatalogPaper[] = [
  // 일반지
  {
    id: "mojo-white",
    name: "백색모조지",
    maker: null,
    line: null,
    category: "general",
    aliases: ["모조지", "백상지", "백색 모조"],
    note: NOTE_GENERIC,
    weights: [
      weight(70, pfa(MOJO, 83)),
      weight(
        80,
        pfa(MOJO, 95),
        value("wowpress", 95),
        value("sodaWeight", 95),
        value("sodaSpine", 90),
        value("printallday", 90),
      ),
      weight(90, pfa(MOJO, 100)),
      weight(
        100,
        pfa(MOJO, 115),
        value("wowpress", 115),
        value("sodaWeight", 115),
        value("sodaSpine", 114),
        value("printallday", 113),
      ),
      weight(120, pfa(MOJO, 135), value("wowpress", 140), value("sodaWeight", 140), value("sodaSpine", 134)),
      weight(150, pfa(MOJO, 162), value("wowpress", 175), value("sodaWeight", 175)),
      weight(180, pfa(MOJO, 195), value("wowpress", 200), value("sodaWeight", 200)),
      weight(220, pfa(MOJO, 240), value("wowpress", 245), value("sodaWeight", 245)),
      weight(260, pfa(MOJO, 290), value("wowpress", 285), value("sodaWeight", 285)),
    ],
  },
  {
    id: "mojo-cream",
    name: "미색모조지",
    maker: null,
    line: null,
    category: "general",
    aliases: ["모조지", "백상지", "미색 모조"],
    note: NOTE_GENERIC,
    weights: [
      weight(70, pfa(MOJO, 84)),
      weight(
        80,
        pfa(MOJO, 95),
        value("wowpress", 95),
        value("sodaWeight", 95),
        value("sodaSpine", 90),
        value("printallday", 90),
      ),
      weight(
        100,
        pfa(MOJO, 115),
        value("wowpress", 115),
        value("sodaWeight", 115),
        value("sodaSpine", 114),
        value("printallday", 113),
      ),
      weight(120, pfa(MOJO, 135), value("wowpress", 140), value("sodaWeight", 140)),
    ],
  },
  {
    id: "new-baeksang",
    name: "뉴백상지",
    maker: null,
    line: null,
    category: "general",
    aliases: ["뉴백상", "뉴백상플러스"],
    note: "두께를 적은 출처를 확인하지 못했어요. 두께를 직접 입력하거나 백색모조지의 값을 참고해 주세요.",
    weights: [],
  },
  {
    id: "newplus-white",
    name: "뉴플러스 백색",
    maker: "한솔제지",
    line: "뉴플러스",
    category: "general",
    aliases: ["뉴플러스", "new plus"],
    note: "제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요. 70g과 90g은 두께를 확인하지 못했어요.",
    weights: [
      weight(70),
      weight(80, pfa(NEWPLUS, 81), value("sodaSpine", 80)),
      weight(90),
      weight(100, pfa(NEWPLUS, 101), value("printallday", 100), value("sodaSpine", 95)),
      weight(120, pfa(NEWPLUS, 126)),
    ],
  },
  {
    id: "newplus-cream",
    name: "뉴플러스 미색",
    maker: "한솔제지",
    line: "뉴플러스",
    category: "general",
    aliases: ["뉴플러스", "new plus"],
    note: "제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요. 70g, 90g, 120g은 두께를 확인하지 못했어요.",
    weights: [
      weight(70),
      weight(80, pfa(NEWPLUS, 84), value("sodaSpine", 80)),
      weight(90),
      weight(100, pfa(NEWPLUS, 108), value("printallday", 100), value("sodaSpine", 95)),
      weight(120),
    ],
  },
  {
    id: "hiplus",
    name: "하이플러스",
    maker: "한솔제지",
    line: "하이플러스",
    category: "general",
    aliases: ["hi plus"],
    note: "제지사는 평량만 공개해요. 두께를 직접 입력해 주세요.",
    weights: [weight(90), weight(100), weight(120)],
  },

  // 코팅지
  {
    id: "snow",
    name: "스노우지",
    maker: null,
    line: null,
    category: "coated",
    aliases: ["스노우", "snow", "매트지"],
    note: `${NOTE_GENERIC} 제지사 값은 무림페이퍼 네오스타스노우화이트의 물성표예요.`,
    weights: [
      weight(80, value("moorimSnow", 71, { tolerance: 5 })),
      weight(90, value("moorimSnow", 81, { tolerance: 5 })),
      weight(
        100,
        value("moorimSnow", 91, { tolerance: 5 }),
        pfa(SNOW, 92),
        value("wowpress", 95),
        value("sodaWeight", 95),
        value("sodaSpine", 96),
        value("printallday", 90),
      ),
      weight(
        120,
        value("moorimSnow", 108, { tolerance: 5 }),
        pfa(SNOW, 108),
        value("wowpress", 115),
        value("sodaWeight", 115),
        value("sodaSpine", 115),
        value("printallday", 109),
      ),
      weight(
        150,
        value("moorimSnow", 140, { tolerance: 5 }),
        pfa(SNOW, 140),
        value("wowpress", 150),
        value("sodaWeight", 150),
        value("sodaSpine", 146),
      ),
      weight(
        180,
        value("moorimSnow", 176, { tolerance: 5 }),
        pfa(SNOW, 176),
        value("wowpress", 175),
        value("sodaWeight", 175),
        value("sodaSpine", 180),
      ),
      weight(
        200,
        value("moorimSnow", 200, { tolerance: 5 }),
        pfa(SNOW, 200),
        value("wowpress", 190),
        value("sodaWeight", 190),
        value("sodaSpine", 200),
      ),
      weight(
        250,
        value("moorimSnow", 260, { tolerance: 10 }),
        pfa(SNOW, 260),
        value("wowpress", 250),
        value("sodaWeight", 250),
        value("sodaSpine", 253),
      ),
      weight(
        300,
        value("moorimSnow", 320, { tolerance: 10 }),
        pfa(SNOW, 320),
        value("wowpress", 300),
        value("sodaWeight", 300),
      ),
      weight(350, value("moorimSnow", 380, { tolerance: 10 })),
      weight(400, pfa(SNOW, 430)),
    ],
  },
  {
    id: "art",
    name: "아트지",
    maker: null,
    line: null,
    category: "coated",
    aliases: ["아트", "art", "유광지"],
    note: `${NOTE_GENERIC} 제지사 값은 무림페이퍼 네오스타아트의 물성표예요.`,
    weights: [
      weight(80, value("moorimArt", 64, { tolerance: 3 })),
      weight(90, value("moorimArt", 70, { tolerance: 3 }), pfa(ART, 78)),
      weight(
        100,
        value("moorimArt", 80, { tolerance: 3 }),
        pfa(ART, 80),
        value("wowpress", 80),
        value("sodaWeight", 80),
        value("sodaSpine", 81),
        value("printallday", 80),
      ),
      weight(
        120,
        value("moorimArt", 96, { tolerance: 3 }),
        pfa(ART, 96),
        value("wowpress", 100),
        value("sodaWeight", 100),
        value("sodaSpine", 97),
      ),
      weight(
        150,
        value("moorimArt", 125, { tolerance: 3 }),
        pfa(ART, 125),
        value("wowpress", 125),
        value("sodaWeight", 125),
        value("sodaSpine", 123),
      ),
      weight(
        180,
        value("moorimArt", 152, { tolerance: 3 }),
        pfa(ART, 151),
        value("wowpress", 155),
        value("sodaWeight", 155),
        value("sodaSpine", 149),
      ),
      weight(
        200,
        value("moorimArt", 178, { tolerance: 3 }),
        pfa(ART, 178),
        value("wowpress", 180),
        value("sodaWeight", 180),
        value("sodaSpine", 173),
      ),
      weight(
        250,
        value("moorimArt", 235, { tolerance: 5 }),
        pfa(ART, 235),
        value("wowpress", 230),
        value("sodaWeight", 230),
        value("sodaSpine", 222),
      ),
      weight(
        300,
        value("moorimArt", 290, { tolerance: 5 }),
        pfa(ART, 290),
        value("wowpress", 285),
        value("sodaWeight", 285),
      ),
      weight(350, value("moorimArt", 342, { tolerance: 5 })),
    ],
  },
  {
    id: "duomatt",
    name: "듀오매트",
    maker: null,
    line: null,
    category: "coated",
    aliases: ["듀오 매트", "duo matt"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },
  {
    id: "matt-premium",
    name: "매트프리미엄",
    maker: "한솔제지",
    line: "Hi-Q 매트프리미엄",
    category: "coated",
    aliases: ["매트 프리미엄", "hi-q"],
    note: "제지사는 평량만 공개해요. 두께를 직접 입력해 주세요.",
    weights: [weight(107), weight(132), weight(161)],
  },
  {
    id: "snow-white",
    name: "스노우화이트",
    maker: "무림페이퍼",
    line: "네오스타스노우화이트",
    category: "coated",
    aliases: ["스노우 화이트", "네오스타", "snow white"],
    note: null,
    weights: single(
      (um) => value("moorimSnow", um, { tolerance: 5 }),
      [
        [80, 71],
        [90, 81],
        [100, 91],
        [120, 108],
        [150, 140],
        [180, 176],
        [200, 200],
      ],
    ).concat(
      single(
        (um) => value("moorimSnow", um, { tolerance: 10 }),
        [
          [250, 260],
          [300, 320],
          [350, 380],
        ],
      ),
    ),
  },

  // 고급지
  {
    id: "rendezvous-natural",
    name: "랑데뷰 내츄럴",
    maker: "삼화페이퍼",
    line: "랑데뷰",
    category: "fine",
    aliases: ["랑데부", "랑데뷰 네츄럴", "rendezvous"],
    note: "제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요.",
    weights: rendezvousWeights(),
  },
  {
    id: "rendezvous-ultra",
    name: "랑데뷰 울트라화이트",
    maker: "삼화페이퍼",
    line: "랑데뷰",
    category: "fine",
    aliases: ["랑데부", "rendezvous"],
    note: "제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요.",
    weights: rendezvousWeights(),
  },
  {
    id: "rendezvous-x",
    name: "랑데뷰 엑스화이트",
    maker: "삼화페이퍼",
    line: "랑데뷰",
    category: "fine",
    aliases: ["랑데부", "x white", "rendezvous"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },
  {
    id: "montblanc",
    name: "몽블랑",
    maker: "한솔제지",
    line: null,
    category: "fine",
    aliases: ["montblanc"],
    note: NOTE_PFA_ONLY,
    weights: single(
      (um) => pfa(MONTBLANC, um),
      [
        [90, 119],
        [100, 142],
        [130, 184],
        [160, 229],
        [190, 267],
        [210, 289],
        [240, 323],
      ],
    ),
  },
  {
    id: "arte",
    name: "아르떼",
    maker: "한국제지",
    line: null,
    category: "fine",
    aliases: ["아르테", "arte"],
    note: NOTE_PFA_ONLY,
    weights: [
      ...single(
        (um) => pfa(ARTE, um),
        [
          [90, 123],
          [105, 149],
          [130, 183],
          [160, 223],
          [190, 261],
          [210, 286],
          [230, 312],
        ],
      ),
      weight(310, pfa(ARTE, 340, { doubt: "230g이 312μm인데 310g이 340μm로 적혀 있어요. 잘못 적힌 값으로 보여요." })),
    ],
  },
  {
    id: "ensemble",
    name: "앙상블",
    maker: "한솔제지",
    line: "앙상블E클래스",
    category: "fine",
    aliases: ["ensemble"],
    note: NOTE_PFA_ONLY,
    weights: single(
      (um) => pfa(ENSEMBLE, um),
      [
        [90, 120],
        [100, 155],
        [130, 190],
        [160, 225],
        [190, 262],
        [210, 290],
        [230, 318],
      ],
    ),
  },
  {
    id: "vent-nouveau",
    name: "반누보",
    maker: "두성종이",
    line: null,
    category: "fine",
    aliases: ["반 누보", "vent nouveau"],
    note: "유통사 값은 두성종이가 제지사 측정치라고 밝힌 값이에요.",
    weights: [
      weight(122, value("doosung", 170), pfa(VENT_NOUVEAU, 162)),
      weight(151, value("doosung", 200), pfa(VENT_NOUVEAU, 194)),
      weight(175, value("doosung", 235), pfa(VENT_NOUVEAU, 231)),
      weight(204, value("doosung", 270), pfa(VENT_NOUVEAU, 277)),
      weight(227, value("doosung", 305), pfa(VENT_NOUVEAU, 306)),
      weight(250, value("doosung", 325), pfa(VENT_NOUVEAU, 338)),
      weight(273, value("doosung", 370), pfa(VENT_NOUVEAU, 369)),
      weight(320, value("doosung", 430), pfa(VENT_NOUVEAU, 430)),
    ],
  },
  {
    id: "renoir",
    name: "르느와르",
    maker: null,
    line: null,
    category: "fine",
    aliases: ["르노와르", "르누아르", "renoir"],
    note: "인쇄소마다 평량과 두께가 맞지 않아 싣지 않았어요. 두께를 직접 입력해 주세요.",
    weights: [],
  },
  {
    id: "imagine",
    name: "이매진",
    maker: null,
    line: null,
    category: "fine",
    aliases: ["imagine"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },
  {
    id: "village",
    name: "빌리지",
    maker: null,
    line: null,
    category: "fine",
    aliases: ["village"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },
  {
    id: "iris",
    name: "아이리스",
    maker: null,
    line: null,
    category: "fine",
    aliases: ["iris"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },

  // 벌크지
  {
    id: "green-light",
    name: "그린라이트",
    maker: "전주페이퍼",
    line: "그린 Light",
    category: "bulk",
    aliases: ["그린 라이트", "green light"],
    note: null,
    weights: single(
      (um) => value("jeonju", um, { tolerance: 3 }),
      [
        [70, 105],
        [80, 120],
        [90, 135],
        [100, 152],
      ],
    ),
  },
  {
    id: "hibulk-matt",
    name: "하이벌크 매트지",
    maker: null,
    line: null,
    category: "bulk",
    aliases: ["하이벌크", "hi bulk"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },
  {
    id: "e-light",
    name: "이라이트",
    maker: "전주페이퍼",
    line: "E-Light",
    category: "bulk",
    aliases: ["e-light", "e라이트", "이 라이트"],
    note: null,
    weights: [
      weight(70, value("jeonju", 114, { tolerance: 3 }), value("printallday", 115)),
      weight(80, value("jeonju", 130, { tolerance: 3 }), value("printallday", 130)),
    ],
  },
  {
    id: "comic",
    name: "중질만화",
    maker: "전주페이퍼",
    line: "중질만화S",
    category: "bulk",
    aliases: ["중질만화지", "만화지"],
    note: null,
    weights: single(
      (um) => value("jeonju", um, { tolerance: 3 }),
      [
        [70, 125],
        [80, 135],
      ],
    ),
  },

  // 특수지
  {
    id: "leathack",
    name: "레자크",
    maker: "삼화페이퍼",
    line: null,
    category: "special",
    aliases: ["레쟈크", "leathack"],
    note: `${NOTE_PFA_RATIO} 무늬와 색상에 따라 달라요.`,
    weights: single(
      (um) => pfa(LEATHACK, um),
      [
        [110, 130],
        [120, 144],
        [150, 180],
      ],
    ),
  },
  {
    id: "kraft",
    name: "크라프트지",
    maker: null,
    line: null,
    category: "special",
    aliases: ["크라프트", "kraft"],
    note: NOTE_UNVERIFIED,
    weights: [],
  },
  {
    id: "marshmallow",
    name: "매쉬멜로우",
    maker: "삼원페이퍼",
    line: null,
    category: "special",
    aliases: ["마쉬맬로우", "마시멜로", "marshmallow"],
    note: NOTE_PFA_RATIO,
    weights: single(
      (um) => pfa(MARSHMALLOW, um),
      [
        [105, 125],
        [128, 154],
        [157, 188],
        [186, 223],
        [209, 251],
        [233, 280],
        [262, 314],
      ],
    ),
  },
  {
    id: "tintoretto",
    name: "띤또레또",
    maker: "삼원페이퍼",
    line: null,
    category: "special",
    aliases: ["틴토레토", "tintoretto"],
    note: NOTE_PFA_RATIO,
    weights: single(
      (um) => pfa(TINTORETTO, um),
      [
        [200, 270],
        [250, 338],
        [300, 405],
      ],
    ),
  },
  {
    id: "stardream",
    name: "스타드림",
    maker: "두성종이",
    line: null,
    category: "special",
    aliases: ["star dream", "stardream"],
    note: NOTE_PFA_ONLY,
    weights: single(
      (um) => pfa(STARDREAM, um),
      [
        [120, 154],
        [240, 302],
      ],
    ),
  },
  {
    id: "majestic",
    name: "마제스틱",
    maker: "삼원페이퍼",
    line: null,
    category: "special",
    aliases: ["majestic"],
    note: NOTE_PFA_RATIO,
    weights: single(
      (um) => pfa(MAJESTIC, um),
      [
        [120, 150],
        [200, 250],
        [250, 313],
      ],
    ),
  },
];

const PAPER_BY_ID = new Map(PAPERS.map((paper) => [paper.id, paper]));

export function findPaper(id: string): CatalogPaper | null {
  return PAPER_BY_ID.get(id) ?? null;
}

export function findWeight(paper: CatalogPaper, gsm: number): CatalogWeight | null {
  return paper.weights.find((item) => item.gsm === gsm) ?? null;
}

/** 값을 기본값으로 먼저 쓰는 순서로 늘어놓는다. 의심스러운 값은 맨 뒤다. */
export function orderedValues(item: CatalogWeight): ThicknessValue[] {
  const rank = (entry: ThicknessValue) =>
    (entry.doubt ? 100 : 0) + KIND_RANK[sourceOf(entry.source).kind] * 10 + (SOURCE_ORDER.get(entry.source) ?? 0) / 100;
  return [...item.values].sort((a, b) => rank(a) - rank(b));
}

/** 기준 인쇄소가 이 평량에 낸 두께다. 없거나 의심스러운 값이면 `null`이다. */
export function basisValue(item: CatalogWeight, basis: PrinterBasis): ThicknessValue | null {
  for (const source of basis.sources) {
    const entry = item.values.find((value) => value.source === source);
    if (entry && !entry.doubt) return entry;
  }
  return null;
}

/**
 * 평량의 기본 두께다. 기준 인쇄소를 골랐으면 그 인쇄소의 값이 먼저다.
 * 그 값이 없거나 기준을 고르지 않았으면 제지사, 유통사, 인쇄소의 순서로 고른다.
 * 값이 없거나 의심스러운 값뿐이면 `null`이다. 그때는 사용자가 두께를 넣어야 한다.
 */
export function defaultValue(item: CatalogWeight, basis: PrinterBasis | null = null): ThicknessValue | null {
  const preferred = basis ? basisValue(item, basis) : null;
  if (preferred) return preferred;
  const first = orderedValues(item)[0];
  return first && !first.doubt ? first : null;
}

/** 기준 인쇄소가 두께를 낸 평량의 수다. */
export function basisCoverage(basis: PrinterBasis): number {
  return PAPERS.reduce(
    (sum, paper) => sum + paper.weights.filter((item) => basisValue(item, basis) !== null).length,
    0,
  );
}

/** 기본값으로 고른 까닭이다. 화면과 기록에 보인다. */
export function defaultReason(entry: ThicknessValue, basis: PrinterBasis | null = null): string {
  const source = sourceOf(entry.source);
  if (basis) {
    return basis.sources.includes(entry.source)
      ? `기준으로 고른 ${basis.name}의 값이라 기본값으로 써요.`
      : `${basis.name}에는 이 평량의 값이 없어 다른 출처의 값을 써요.`;
  }
  if (source.kind === "manufacturer") return "제지사가 공개한 값이라 기본값으로 써요.";
  if (source.kind === "distributor") return "제지사 값이 없어 공식 유통사가 공개한 값을 써요.";
  return "제지사와 유통사가 공개한 값이 없어 인쇄소의 참고값을 써요.";
}

/** 평량의 두께를 얼마나 확인했는지다. */
export type WeightStatus = "official" | "printer" | "doubt" | "none";

export function weightStatus(item: CatalogWeight): WeightStatus {
  const chosen = defaultValue(item);
  if (!chosen) return item.values.length > 0 ? "doubt" : "none";
  return sourceOf(chosen.source).kind === "printer" ? "printer" : "official";
}

/** 출처들이 낸 두께의 범위다. 의심스러운 값은 뺀다. 값이 없으면 `null`이다. */
export function thicknessRange(item: CatalogWeight): { min: number; max: number } | null {
  const values = item.values.filter((entry) => !entry.doubt).map((entry) => entry.um);
  if (values.length === 0) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** 값을 확인한 주소다. */
export function valueUrl(entry: ThicknessValue): string {
  return entry.url ?? sourceOf(entry.source).url;
}

/** 찾는 말을 비교하기 좋게 바꾼다. 빈칸을 없애고 소문자로 맞춘다. */
function fold(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

/** 이름, 다른 이름, 제지사, 제품 이름에서 찾는다. 찾는 말이 비었으면 모두 돌려준다. */
export function searchPapers(papers: CatalogPaper[], query: string): CatalogPaper[] {
  const needle = fold(query);
  if (needle === "") return papers;
  return papers.filter((paper) =>
    [paper.name, paper.maker ?? "", paper.line ?? "", ...paper.aliases].some((field) => fold(field).includes(needle)),
  );
}
