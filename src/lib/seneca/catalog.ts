/**
 * 세네카 계산기의 용지 카탈로그다. 용지와 평량마다 한 장의 두께를 출처와 함께 싣는다.
 *
 * 싣는 규칙은 다음과 같다.
 * - 출처의 원문을 직접 열어 확인한 값만 싣는다. 확인한 날은 `CATALOG_CHECKED`다.
 * - 출처마다 값이 다르면 모두 싣는다. 평균을 내거나 하나로 합치지 않는다.
 * - 기본값은 제지사가 공개한 값을 먼저 쓰고, 없으면 공식 유통사, 그다음 인쇄소의 값을 쓴다.
 * - 두께를 적은 출처가 없는 평량은 추정값을 싣는다. 추정값은 출처의 값과 섞지 않고 "추정값"으로 따로 표시하며,
 *   확인한 값이 하나라도 있으면 기본값으로 쓰지 않는다. 추정한 방법을 값마다 적는다.
 * - 평량은 출처에 있는 것만 싣는다. 출처에 없는 평량을 지어내지 않는다.
 *
 * 사용자가 넣은 두께와 사용자 지정 용지는 여기에 섞지 않고 따로 보관한다.
 * 내용을 고치면 `CATALOG_VERSION`을 올린다.
 */

import { t } from "../i18n";

export const CATALOG_VERSION = 2;
/** 출처의 원문을 확인한 날이다. */
export const CATALOG_CHECKED = "2026-12-06";

export type PaperCategory = "general" | "coated" | "fine" | "bulk" | "special";

export const CATEGORIES: { value: PaperCategory; label: string }[] = [
  { value: "general", label: t("일반지") },
  { value: "coated", label: t("코팅지") },
  { value: "fine", label: t("고급지") },
  { value: "bulk", label: t("벌크지") },
  { value: "special", label: t("특수지") },
];

/** 값을 낸 곳의 종류다. 앞에 있을수록 기본값으로 먼저 쓴다. 추정값은 출처가 낸 값이 아니라 계산한 값이다. */
export type SourceKind = "manufacturer" | "distributor" | "printer" | "estimate";

export const SOURCE_KIND_LABELS: Record<SourceKind, string> = {
  manufacturer: t("제지사 공개값"),
  distributor: t("유통사 공개값"),
  printer: t("인쇄소 참고값"),
  estimate: t("추정값"),
};

const KIND_RANK: Record<SourceKind, number> = { manufacturer: 0, distributor: 1, printer: 2, estimate: 3 };

export interface CatalogSource {
  id: string;
  name: string;
  kind: SourceKind;
  /** 원문의 주소다. 추정값은 원문이 없어 `null`이다. */
  url: string | null;
}

/**
 * 출처의 목록이다. 같은 종류 안에서는 앞에 있는 출처를 기본값으로 먼저 쓴다.
 * 인쇄소 가운데 프파를 앞에 둔다. 용지와 색상별로 값을 나누어 싣고, 아트지와 스노우지의 값이 제지사 물성표와 맞기 때문이다.
 * 와팩은 0.01 mm 단위로 줄인 값을 실어 맨 뒤에 둔다.
 */
export const SOURCES = [
  {
    id: "moorimArt",
    name: t("무림페이퍼 네오스타아트 물성표"),
    kind: "manufacturer",
    url: "https://neoforet.co.kr/resources/static/common/catalog/contactus/art/neostar_art.pdf",
  },
  {
    id: "moorimSnow",
    name: t("무림페이퍼 네오스타스노우화이트 물성표"),
    kind: "manufacturer",
    url: "https://neoforet.co.kr/resources/static/common/catalog/contactus/art/neostar_snowwhite.pdf",
  },
  {
    id: "jeonju",
    name: t("전주페이퍼 출판용지 제품표"),
    kind: "manufacturer",
    url: "https://www.jeonjupaper.com/publicationpaper",
  },
  {
    id: "doosung",
    name: t("두성종이 반누보 상품 구성표"),
    kind: "distributor",
    url: "https://www.doosungpaper.co.kr/goods/goods_view.php?goodsNo=1000000173",
  },
  { id: "pfa", name: t("프파 용지 안내"), kind: "printer", url: "https://pfa.co.kr/guide/paper" },
  {
    id: "wowpress",
    name: t("와우프레스 용지 평량"),
    kind: "printer",
    url: "https://wowpress.co.kr/wow2.0/w_guide/doc/g1_4.html",
  },
  {
    id: "sodaWeight",
    name: t("소다프린트 용지평량/두께"),
    kind: "printer",
    url: "https://www.sodaprint.kr/sub_html/pop_guide.php?cate_code=16270110",
  },
  {
    id: "sodaSpine",
    name: t("소다프린트 책등높이계산법"),
    kind: "printer",
    url: "https://www.sodaprint.kr/sub_html/pop_guide.php?cate_code=16270112",
  },
  {
    id: "printallday",
    name: t("프린트올데이 지종별 종이 두께"),
    kind: "printer",
    url: "https://printallday.com/create-a-paperback-cover/",
  },
  {
    id: "brprint",
    name: t("바른프린팅연구소 책등 계산기"),
    kind: "printer",
    url: "https://www.brprint.co.kr/cs/seneca_calculator.asp",
  },
  {
    id: "whafac",
    name: t("와팩 종이갤러리"),
    kind: "printer",
    url: "https://www.whafac.com/CateExpert/Catexpert/general_paper_gallery",
  },
  { id: "estimate", name: t("추정값"), kind: "estimate", url: null },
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
  { id: "pfa", name: t("프파"), sources: ["pfa"], allowanceMm: null, bleedMm: null, guideUrl: null },
  { id: "wowpress", name: t("와우프레스"), sources: ["wowpress"], allowanceMm: null, bleedMm: null, guideUrl: null },
  {
    id: "sodaprint",
    name: t("소다프린트"),
    // 책등을 구할 때 쓰라고 낸 표가 먼저다. 그 표에 없는 평량은 용지 평량 표의 값이다.
    sources: ["sodaSpine", "sodaWeight"],
    allowanceMm: 0.5,
    bleedMm: null,
    guideUrl: "https://www.sodaprint.kr/sub_html/pop_guide.php?cate_code=16270112",
  },
  {
    id: "printallday",
    name: t("프린트올데이"),
    sources: ["printallday"],
    allowanceMm: 0.5,
    bleedMm: 4,
    guideUrl: "https://printallday.com/create-a-paperback-cover/",
  },
  {
    id: "brprint",
    name: t("바른프린팅연구소"),
    sources: ["brprint"],
    // 계산기가 쪽수에 용지의 계수만 곱하고 여유를 더하지 않는다.
    allowanceMm: 0,
    bleedMm: null,
    guideUrl: "https://www.brprint.co.kr/cs/seneca_calculator.asp",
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
  /** 추정한 방법이다. 추정값에만 있다. */
  method?: string;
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

/** 확인한 평량과 그 두께다. 추정의 근거로 쓴다. */
type Known = { gsm: number; um: number };

/**
 * 같은 용지의 확인한 두 평량 사이를 곧게 이은 추정값이다.
 * 같은 제품은 평량이 달라도 밀도가 거의 같아 두께가 평량을 따라 늘어난다.
 */
function between(gsm: number, low: Known, high: Known, from: string): ThicknessValue {
  const um = Math.round(low.um + ((high.um - low.um) * (gsm - low.gsm)) / (high.gsm - low.gsm));
  return {
    source: "estimate",
    um,
    method: t("{0}의 {1}g({2} μm)과 {3}g({4} μm) 사이를 평량에 맞추어 이은 값이에요.", from, low.gsm, low.um, high.gsm, high.um),
  };
}

/** 가장 가까운 확인한 평량의 두께를 평량에 비례해 옮긴 추정값이다. 확인한 평량의 바깥에 있는 평량에 쓴다. */
function scaled(gsm: number, near: Known, from: string): ThicknessValue {
  return {
    source: "estimate",
    um: Math.round((near.um * gsm) / near.gsm),
    method: t("{0}의 {1}g({2} μm)을 평량에 비례해 옮긴 값이에요.", from, near.gsm, near.um),
  };
}

const NOTE_GENERIC = t("제품이 아닌 지종의 이름이에요. 제지사와 제품에 따라 두께가 달라요.");
const NOTE_PFA_RATIO = t("프파의 값은 평량에 일정한 수를 곱한 값과 같아 환산값일 수 있어요.");
const NOTE_WHAFAC_ONLY = t("두께의 출처가 와팩 종이갤러리 한 곳뿐이에요. 0.01 mm 단위로 줄인 참고값이에요.");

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

const LISTED: CatalogPaper[] = [
  // 일반지
  {
    id: "mojo-white",
    name: t("백색모조지"),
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
    name: t("미색모조지"),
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
    name: t("뉴백상지"),
    maker: t("한솔제지"),
    line: t("뉴백상플러스"),
    category: "general",
    aliases: ["뉴백상", "뉴백상플러스"],
    note: t("평량은 한솔제지 뉴백상플러스의 것이에요. 제지사는 평량만 공개하고 두께를 적은 출처가 없어 모두 추정값이에요."),
    weights: [weight(80), weight(90), weight(100), weight(120), weight(150), weight(180), weight(220)],
  },
  {
    id: "newplus-white",
    name: t("뉴플러스 백색"),
    maker: t("한솔제지"),
    line: t("뉴플러스"),
    category: "general",
    aliases: ["뉴플러스", "new plus"],
    note: t("제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요. 70g과 90g은 두께를 적은 출처가 없어 추정값을 실었어요."),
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
    name: t("뉴플러스 미색"),
    maker: t("한솔제지"),
    line: t("뉴플러스"),
    category: "general",
    aliases: ["뉴플러스", "new plus"],
    note: t("제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요. 70g, 90g, 120g은 두께를 적은 출처가 없어 추정값을 실었어요."),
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
    name: t("하이플러스"),
    maker: t("한솔제지"),
    line: t("하이플러스"),
    category: "general",
    aliases: ["hi plus"],
    note: t("제지사는 평량만 공개해요. 두께의 출처가 인쇄소 한 곳뿐이고, 120g은 추정값이에요."),
    weights: [weight(90), weight(100), weight(120)],
  },

  // 코팅지
  {
    id: "snow",
    name: t("스노우지"),
    maker: null,
    line: null,
    category: "coated",
    aliases: ["스노우", "snow", "매트지"],
    note: t("{0} 제지사 값은 무림페이퍼 네오스타스노우화이트의 물성표예요.", NOTE_GENERIC),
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
    name: t("아트지"),
    maker: null,
    line: null,
    category: "coated",
    aliases: ["아트", "art", "유광지"],
    note: t("{0} 제지사 값은 무림페이퍼 네오스타아트의 물성표예요.", NOTE_GENERIC),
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
    name: t("듀오매트"),
    maker: null,
    line: null,
    category: "coated",
    aliases: ["듀오 매트", "duo matt"],
    note: t("평량은 북토리의 용지 목록에서 확인했어요. 두께를 적은 출처가 없어 모두 추정값이에요."),
    weights: [weight(120), weight(150), weight(180)],
  },
  {
    id: "matt-premium",
    name: t("매트프리미엄"),
    maker: t("한솔제지"),
    line: t("Hi-Q 매트프리미엄"),
    category: "coated",
    aliases: ["매트 프리미엄", "hi-q"],
    note: t("제지사는 평량만 공개해요. 두께를 적은 출처가 없어 모두 추정값이에요."),
    weights: [weight(107), weight(132), weight(161)],
  },
  {
    id: "snow-white",
    name: t("스노우화이트"),
    maker: t("무림페이퍼"),
    line: t("네오스타스노우화이트"),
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
    name: t("랑데뷰 내츄럴"),
    maker: t("삼화페이퍼"),
    line: t("랑데뷰"),
    category: "fine",
    aliases: ["랑데부", "랑데뷰 네츄럴", "rendezvous"],
    note: t("제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요."),
    weights: rendezvousWeights(),
  },
  {
    id: "rendezvous-ultra",
    name: t("랑데뷰 울트라화이트"),
    maker: t("삼화페이퍼"),
    line: t("랑데뷰"),
    category: "fine",
    aliases: ["랑데부", "rendezvous"],
    note: t("제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요."),
    weights: rendezvousWeights(),
  },
  {
    id: "rendezvous-x",
    name: t("랑데뷰 엑스화이트"),
    maker: t("삼화페이퍼"),
    line: t("랑데뷰"),
    category: "fine",
    aliases: ["랑데부", "x white", "rendezvous"],
    note: t("{0} 와팩은 랑데뷰의 색을 나누지 않고 값을 하나로 실어요.", NOTE_WHAFAC_ONLY),
    weights: [],
  },
  {
    id: "montblanc",
    name: t("몽블랑"),
    maker: t("한솔제지"),
    line: null,
    category: "fine",
    aliases: ["montblanc"],
    note: t("두께는 인쇄소마다 달라요. 색을 나누지 않은 값이에요."),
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
    name: t("아르떼"),
    maker: t("한국제지"),
    line: null,
    category: "fine",
    aliases: ["아르테", "arte"],
    note: t("제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요. 색을 나누지 않은 값이에요."),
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
      weight(310, pfa(ARTE, 340, { doubt: t("230g이 312μm인데 310g이 340μm로 적혀 있어요. 잘못 적힌 값으로 보여요.") })),
    ],
  },
  {
    id: "ensemble",
    name: t("앙상블"),
    maker: t("한솔제지"),
    line: t("앙상블E클래스"),
    category: "fine",
    aliases: ["ensemble"],
    note: t("제지사는 평량만 공개해요. 두께는 인쇄소마다 달라요."),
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
    name: t("반누보"),
    maker: t("두성종이"),
    line: null,
    category: "fine",
    aliases: ["반 누보", "vent nouveau"],
    note: t("유통사 값은 두성종이가 제지사 측정치라고 밝힌 값이에요."),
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
    name: t("르느와르"),
    maker: null,
    line: null,
    category: "fine",
    aliases: ["르노와르", "르누아르", "renoir"],
    note: t("두께가 출처마다 많이 달라요. 소다프린트가 120g으로 적은 값은 다른 곳에 없는 평량이라 싣지 않았어요."),
    weights: [],
  },
  {
    id: "imagine",
    name: t("이매진"),
    maker: null,
    line: null,
    category: "fine",
    aliases: ["imagine"],
    note: NOTE_WHAFAC_ONLY,
    weights: [],
  },
  {
    id: "village",
    name: t("빌리지"),
    maker: null,
    line: null,
    category: "fine",
    aliases: ["village"],
    note: t("{0} 120g은 와팩에도 두께가 없어 추정값을 실었어요.", NOTE_WHAFAC_ONLY),
    weights: [],
  },
  {
    id: "iris",
    name: t("아이리스"),
    maker: t("삼화페이퍼"),
    line: null,
    category: "fine",
    aliases: ["iris"],
    note: t("평량은 프린트올데이의 용지 안내에서 확인했어요. 두께를 적은 출처가 없어 모두 추정값이에요."),
    weights: [weight(105), weight(130), weight(160), weight(210), weight(230)],
  },

  // 벌크지
  {
    id: "green-light",
    name: t("그린라이트"),
    maker: t("전주페이퍼"),
    line: t("그린 Light"),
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
    name: t("하이벌크 매트지"),
    maker: null,
    line: null,
    category: "bulk",
    aliases: ["하이벌크", "hi bulk"],
    note: t("제품이 아닌 지종의 이름이라 평량과 두께가 제품마다 달라요. 한솔제지의 제품은 매트프리미엄을 골라 주세요. 그 밖에는 두께를 직접 입력해 주세요."),
    weights: [],
  },
  {
    id: "e-light",
    name: t("이라이트"),
    maker: t("전주페이퍼"),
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
    name: t("중질만화"),
    maker: t("전주페이퍼"),
    line: t("중질만화S"),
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
    name: t("레자크"),
    maker: t("삼화페이퍼"),
    line: null,
    category: "special",
    aliases: ["레쟈크", "leathack"],
    note: t("{0} 무늬와 색상에 따라 달라요.", NOTE_PFA_RATIO),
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
    name: t("크라프트지"),
    maker: null,
    line: null,
    category: "special",
    aliases: ["크라프트", "kraft"],
    note: t("{0} 두성종이의 크라프트지로 실은 값이며, 다른 회사의 크라프트지는 두께가 달라요.", NOTE_WHAFAC_ONLY),
    weights: [],
  },
  {
    id: "marshmallow",
    name: t("매쉬멜로우"),
    maker: t("삼원페이퍼"),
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
    name: t("띤또레또"),
    maker: t("삼원페이퍼"),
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
    name: t("스타드림"),
    maker: t("두성종이"),
    line: null,
    category: "special",
    aliases: ["star dream", "stardream"],
    note: t("와팩은 240g을 290~320 μm의 범위로 적어 그 값은 싣지 않았어요."),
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
    name: t("마제스틱"),
    maker: t("삼원페이퍼"),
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

/** 용지별 표다. `용지: [[평량, 두께], …]`이며 두께의 단위는 마이크로미터다. */
type Table = Record<string, [number, number][]>;

/**
 * 바른프린팅연구소의 책등 계산기가 쓰는 값이다. 계산기는 쪽수에 용지의 계수(쪽당 mm)를 곱한다.
 * 한 장은 두 쪽이므로 계수에 2를 곱해 한 장의 두께로 옮기고 1 μm 단위로 반올림했다.
 * 색을 나눈 용지는 색이 맞는 값만, 한 용지에 값이 둘인 평량(앙상블 130g)은 싣지 않았다.
 */
const BRPRINT: Table = {
  "mojo-white": [
    [70, 85],
    [80, 92],
    [100, 118],
    [120, 135],
    [150, 170],
    [180, 207],
  ],
  "mojo-cream": [
    [70, 85],
    [80, 91],
    [100, 113],
  ],
  "newplus-white": [
    [80, 81],
    [100, 101],
  ],
  "newplus-cream": [
    [80, 79],
    [100, 102],
  ],
  hiplus: [
    [90, 95],
    [100, 110],
  ],
  snow: [
    [100, 88],
    [120, 116],
    [150, 145],
    [180, 179],
    [200, 200],
  ],
  art: [
    [100, 83],
    [120, 100],
    [150, 123],
    [180, 150],
    [200, 192],
  ],
  "rendezvous-natural": [
    [105, 128],
    [130, 170],
    [160, 222],
    [190, 261],
  ],
  "rendezvous-ultra": [
    [105, 135],
    [130, 161],
  ],
  montblanc: [
    [90, 121],
    [100, 131],
    [160, 207],
  ],
  arte: [
    [105, 139],
    [130, 185],
    [160, 225],
  ],
  ensemble: [
    [100, 146],
    [160, 216],
    [190, 263],
    [210, 274],
    [230, 337],
  ],
  renoir: [
    [105, 149],
    [130, 178],
    [160, 224],
    [190, 255],
  ],
  "green-light": [[100, 151]],
};

/**
 * 와팩 종이갤러리가 용지마다 `평량[두께 mm]`로 적은 값이다. 범위로 적은 값과 두께를 비운 평량은 싣지 않았다.
 * 제지사나 유통사의 값이 없는 고급지와 특수지에만 싣는다. 이미 실은 용지는 카탈로그에 있는 평량만 옮겼다.
 */
const RENDEZVOUS_WHAFAC: [number, number][] = [
  [105, 130],
  [130, 170],
  [160, 210],
  [190, 250],
  [210, 270],
  [240, 310],
  [310, 410],
];

const WHAFAC: Table = {
  "rendezvous-natural": RENDEZVOUS_WHAFAC,
  "rendezvous-ultra": RENDEZVOUS_WHAFAC,
  "rendezvous-x": RENDEZVOUS_WHAFAC,
  montblanc: [
    [90, 120],
    [100, 140],
    [130, 180],
    [160, 230],
    [190, 260],
    [210, 290],
    [240, 320],
  ],
  arte: [
    [90, 110],
    [105, 130],
    [130, 170],
    [160, 210],
    [190, 250],
    [210, 270],
    [230, 300],
    [310, 400],
  ],
  ensemble: [
    [90, 120],
    [100, 140],
    [130, 170],
    [160, 200],
    [190, 240],
    [210, 260],
  ],
  renoir: [
    [105, 130],
    [130, 180],
    [160, 210],
    [190, 260],
    [210, 270],
    [230, 310],
  ],
  imagine: [
    [105, 160],
    [130, 195],
    [160, 225],
    [190, 260],
    [210, 295],
    [230, 310],
  ],
  village: [
    [150, 190],
    [200, 250],
    [240, 300],
  ],
  leathack: [
    [110, 130],
    [120, 140],
    [150, 180],
  ],
  kraft: [
    [110, 150],
    [127, 160],
    [150, 190],
    [161, 240],
    [175, 250],
    [205, 280],
    [225, 330],
    [250, 350],
    [275, 370],
    [300, 420],
    [337, 480],
    [440, 620],
    [469, 640],
  ],
  marshmallow: [
    [105, 123],
    [128, 150],
    [157, 180],
    [186, 211],
    [209, 235],
    [233, 255],
    [262, 286],
  ],
  tintoretto: [
    [200, 285],
    [250, 350],
    [300, 430],
  ],
  stardream: [[120, 140]],
  majestic: [
    [120, 150],
    [200, 280],
    [250, 290],
  ],
};

const TABLES: { source: SourceId; table: Table }[] = [
  { source: "brprint", table: BRPRINT },
  { source: "whafac", table: WHAFAC },
];

/** 지종이 같은 용지의 같은 평량 값을 옮긴 추정값이다. 그 용지에 확인한 평량이 하나도 없을 때 쓴다. */
function borrowed(um: number, kind: string, from: string): ThicknessValue {
  return { source: "estimate", um, method: t("같은 {0}인 {1} {2} μm)을 옮긴 값이에요.", kind, from, um) };
}

/** 아이리스의 추정값이다. 러프글로스지이고 평량이 같은 아르떼의 값을 옮긴다. */
function likeArte(um: number): ThicknessValue {
  return borrowed(um, t("러프글로스지"), t("아르떼의 같은 평량(프파"));
}

/** 뉴백상지의 추정값이다. 백상지이고 평량이 같은 백색모조지의 값을 옮긴다. */
function likeMojo(um: number): ThicknessValue {
  return borrowed(um, t("백상지"), t("백색모조지의 같은 평량(프파"));
}

/** 듀오매트의 추정값이다. 북토리가 스노우지로 분류한 용지라 평량이 같은 스노우지의 값을 옮긴다. */
function likeSnow(um: number): ThicknessValue {
  return borrowed(um, t("매트 코팅지"), t("스노우지의 같은 평량(무림페이퍼"));
}

/**
 * 매트프리미엄의 추정값이다. 평량 107, 132, 161g이 일반 매트지 120, 150, 180g의 약 0.89배다.
 * 평량을 낮추고 두께를 지킨 하이벌크지로 보고 그 평량의 스노우지 값을 옮긴다. 이 대응을 적은 출처는 없다.
 */
function bulkyMatt(gsm: number, um: number): ThicknessValue {
  return {
    source: "estimate",
    um,
    method: t("평량을 낮추고 두께를 지킨 하이벌크지로 보고 스노우지 {0}g의 값(무림페이퍼 {1} μm)을 옮긴 값이에요.", gsm, um),
  };
}

/**
 * 두께를 적은 출처가 없는 평량의 추정값이다. `[용지, 평량, 값]`이다.
 * 같은 용지에 확인한 평량이 있으면 그 값에서 구하고, 없으면 지종이 같은 용지의 값을 옮긴다.
 */
const ESTIMATES: [string, number, ThicknessValue][] = [
  ["newplus-white", 70, scaled(70, { gsm: 80, um: 81 }, t("프파"))],
  ["newplus-white", 90, between(90, { gsm: 80, um: 81 }, { gsm: 100, um: 101 }, t("프파"))],
  ["newplus-cream", 70, scaled(70, { gsm: 80, um: 84 }, t("프파"))],
  ["newplus-cream", 90, between(90, { gsm: 80, um: 84 }, { gsm: 100, um: 108 }, t("프파"))],
  ["newplus-cream", 120, scaled(120, { gsm: 100, um: 108 }, t("프파"))],
  ["hiplus", 120, scaled(120, { gsm: 100, um: 110 }, t("바른프린팅연구소"))],
  ["village", 120, scaled(120, { gsm: 150, um: 190 }, t("와팩"))],
  ["new-baeksang", 80, likeMojo(95)],
  ["new-baeksang", 90, likeMojo(100)],
  ["new-baeksang", 100, likeMojo(115)],
  ["new-baeksang", 120, likeMojo(135)],
  ["new-baeksang", 150, likeMojo(162)],
  ["new-baeksang", 180, likeMojo(195)],
  ["new-baeksang", 220, likeMojo(240)],
  ["duomatt", 120, likeSnow(108)],
  ["duomatt", 150, likeSnow(140)],
  ["duomatt", 180, likeSnow(176)],
  ["matt-premium", 107, bulkyMatt(120, 108)],
  ["matt-premium", 132, bulkyMatt(150, 140)],
  ["matt-premium", 161, bulkyMatt(180, 176)],
  ["iris", 105, likeArte(149)],
  ["iris", 130, likeArte(183)],
  ["iris", 160, likeArte(223)],
  ["iris", 210, likeArte(286)],
  ["iris", 230, likeArte(312)],
];

/** 표와 추정값을 용지의 평량에 붙인다. 용지에 없던 평량은 더하고 가벼운 것부터 놓는다. */
function withTables(paper: CatalogPaper): CatalogPaper {
  const extra: [number, ThicknessValue][] = [
    ...TABLES.flatMap(({ source, table }) =>
      (table[paper.id] ?? []).map(([gsm, um]): [number, ThicknessValue] => [gsm, { source, um }]),
    ),
    ...ESTIMATES.filter(([id]) => id === paper.id).map(([, gsm, entry]): [number, ThicknessValue] => [gsm, entry]),
  ];
  if (extra.length === 0) return paper;
  const weights = new Map(paper.weights.map((item) => [item.gsm, [...item.values]]));
  for (const [gsm, entry] of extra) weights.set(gsm, [...(weights.get(gsm) ?? []), entry]);
  return {
    ...paper,
    weights: [...weights].sort(([a], [b]) => a - b).map(([gsm, values]) => ({ gsm, values })),
  };
}

export const PAPERS: CatalogPaper[] = LISTED.map(withTables);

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
  if (source.kind === "estimate") return t("두께를 적은 출처가 없어 추정값을 써요. 인쇄소에서 받은 두께가 있으면 그 값으로 바꿔 주세요.");
  if (basis) {
    return basis.sources.includes(entry.source)
      ? t("기준으로 고른 {0}의 값이라 기본값으로 써요.", basis.name)
      : t("{0}에는 이 평량의 값이 없어 다른 출처의 값을 써요.", basis.name);
  }
  if (source.kind === "manufacturer") return t("제지사가 공개한 값이라 기본값으로 써요.");
  if (source.kind === "distributor") return t("제지사 값이 없어 공식 유통사가 공개한 값을 써요.");
  return t("제지사와 유통사가 공개한 값이 없어 인쇄소의 참고값을 써요.");
}

/** 평량의 두께를 얼마나 확인했는지다. */
export type WeightStatus = "official" | "printer" | "estimate" | "doubt" | "none";

export function weightStatus(item: CatalogWeight, basis: PrinterBasis | null = null): WeightStatus {
  const chosen = defaultValue(item, basis);
  if (!chosen) return item.values.length > 0 ? "doubt" : "none";
  const kind = sourceOf(chosen.source).kind;
  return kind === "estimate" || kind === "printer" ? kind : "official";
}

/** 추정값인지 본다. */
export function isEstimate(entry: ThicknessValue): boolean {
  return sourceOf(entry.source).kind === "estimate";
}

/** 출처가 낸 값만 고른다. 추정값은 뺀다. */
export function sourcedValues(item: CatalogWeight): ThicknessValue[] {
  return item.values.filter((entry) => !isEstimate(entry));
}

/** 출처들이 낸 두께의 범위다. 의심스러운 값과 추정값은 뺀다. 값이 없으면 `null`이다. */
export function thicknessRange(item: CatalogWeight): { min: number; max: number } | null {
  const values = sourcedValues(item)
    .filter((entry) => !entry.doubt)
    .map((entry) => entry.um);
  if (values.length === 0) return null;
  return { min: Math.min(...values), max: Math.max(...values) };
}

/** 값을 확인한 주소다. 추정값은 `null`이다. */
export function valueUrl(entry: ThicknessValue): string | null {
  return entry.url ?? sourceOf(entry.source).url;
}

/** 찾는 말을 비교하기 좋게 바꾼다. 빈칸을 없애고 소문자로 맞춘다. 용지·기록 검색이 함께 쓴다. */
export function fold(text: string): string {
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
