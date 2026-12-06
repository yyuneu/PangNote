<script lang="ts">
  import { CATALOG_CHECKED, PAPERS, sourcedValues, SOURCES } from "./catalog";
  import Sheet from "./Sheet.svelte";

  let { onclose }: { onclose: () => void } = $props();

  const weights = PAPERS.reduce((sum, paper) => sum + paper.weights.length, 0);
  const allWeights = PAPERS.flatMap((paper) => paper.weights);
  /** 두께를 적은 출처가 하나라도 있는 평량의 수다. 추정값은 출처로 세지 않는다. */
  const verified = allWeights.filter((weight) => sourcedValues(weight).length > 0).length;
  /** 출처가 없어 추정값만 실은 평량의 수다. */
  const estimated = allWeights.filter((weight) => weight.values.length > 0 && sourcedValues(weight).length === 0).length;
  /** 두께를 하나도 싣지 못한 용지의 수다. */
  const unverified = PAPERS.filter((paper) => paper.weights.every((weight) => weight.values.length === 0)).length;
  /** 원문을 확인한 출처의 수다. */
  const sources = SOURCES.filter((source) => source.kind !== "estimate").length;
  const [year, month, day] = CATALOG_CHECKED.split("-").map(Number);
</script>

<Sheet title="계산 방법" {onclose}>
  <section>
    <h3>세네카(책등 두께)란</h3>
    <p>
      무선 제본한 책의 등 두께예요. 표지를 펼침면으로 작업할 때 뒷표지와 앞표지 사이에 이만큼의 폭을 넣어요.
    </p>
    <p class="formula">책등 두께 = 내지 장수 × 용지 1장 두께 + 제본 보정</p>
    <p>양면 인쇄는 2쪽이 1장이고, 쪽수가 홀수면 1장을 더 써요. 단면 인쇄는 1쪽이 1장이에요.</p>
  </section>

  <section>
    <h3>쓰는 순서</h3>
    <ol>
      <li>용지와 평량을 골라요. 용지 1장 두께가 자동으로 채워져요.</li>
      <li>내지 페이지 수를 넣어요. 결과가 바로 바뀌어요.</li>
      <li>인쇄소가 책등에 여유를 두라고 하면 제본 보정에 넣어요. 인쇄소마다 0~1 mm로 달라요.</li>
      <li>표지 작업 크기를 펼치면 도련과 날개를 더한 펼침면의 크기가 나와요.</li>
    </ol>
    <p>수를 넣는 칸에서는 위아래 방향키로 값을 올리고 내려요. Shift를 누르면 열 배씩 바뀌어요.</p>
  </section>

  <section>
    <h3>용지 두께의 출처</h3>
    <p>
      카탈로그에는 용지 {PAPERS.length}종, 평량 {weights}개가 있어요. 그 가운데 평량 {verified}개의 두께를 출처 {sources}곳의
      원문에서 확인했어요({year}년 {month}월 {day}일 기준). 기본값은 제지사가 공개한 값, 유통사가 공개한 값, 인쇄소의 참고값의 순서로 골라요.
    </p>
    <p>
      출처마다 값이 다르면 평균하지 않고 모두 보여 줘요. "출처별 두께"를 펼쳐 다른 출처의 값을 고르거나, 인쇄소에서 받은 두께를
      직접 넣을 수 있어요. 직접 넣은 값은 그 계산에만 쓰고 카탈로그는 바꾸지 않아요.
    </p>
    <p>
      맡길 인쇄소가 정해졌으면 용지 옆의 "기준"에서 골라요. 그 인쇄소가 낸 두께를 기본값으로 먼저 쓰고, 안내문에서 확인한 제본
      보정과 도련도 함께 넣어요. 그 인쇄소에 값이 없는 평량은 위의 순서로 골라요.
    </p>
    {#if estimated > 0}
      <p>
        두께를 적은 출처가 없는 평량 {estimated}개에는 추정값을 실었어요. 같은 용지의 확인한 평량에서 평량에 비례해 구하거나, 지종이
        같은 용지의 값을 옮긴 값이에요. 추정값으로 계산하면 결과 옆에 "추정값 포함"이 보이니, 인쇄소에서 받은 두께로 바꿔 주세요.
      </p>
    {/if}
    {#if unverified > 0}
      <p>평량과 두께를 모두 확인하지 못한 용지 {unverified}종은 값을 비워 두었어요. 인쇄소에서 받은 두께를 직접 입력해 주세요.</p>
    {/if}
  </section>

  <section>
    <h3>혼합 내지</h3>
    <p>
      본문과 화보처럼 용지가 다른 내지를 함께 묶을 때 켜요. 묶음마다 용지와 수량을 넣으면 두께를 모두 더해요. 면지처럼 쪽수로 세지
      않는 종이는 장수로 넣어요.
    </p>
  </section>

  <p class="sn-hint">계산값은 참고용이에요. 같은 용지도 생산 시기와 습도에 따라 두께가 달라지므로 제작 전에 인쇄소에 최종 두께를 확인하세요.</p>
</Sheet>

<style>
  section {
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 6px;
  }

  h3 {
    margin: 4px 0 0;
    font-size: 13.5px;
    font-weight: 800;
  }

  p,
  ol {
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 12.5px;
    line-height: 1.65;
    text-wrap: pretty;
  }

  ol {
    padding-left: 18px;
  }

  .formula {
    padding: 10px 12px;
    border-radius: 10px;
    background: var(--pn-accent-soft);
    color: var(--pn-accent-text);
    font-weight: 700;
    text-align: center;
  }

  .sn-hint {
    flex: none;
  }
</style>
