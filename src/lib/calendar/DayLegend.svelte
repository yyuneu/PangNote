<script lang="ts">
  import { t } from "../i18n";
  // 받는 값이 없다. 형식 검사가 이 파일을 컴포넌트로 읽도록 빈 스크립트를 둔다.
</script>

<!--
  목록의 머리 기호가 무엇인지 알리는 범례다. 네모는 Todo, 동그라미는 일정이다.
  기호의 모양은 `DayList`의 네모 칸, 색 동그라미와 같고 크기만 작다.
-->
<p class="legend">
  <span class="item"><span class="mark box" aria-hidden="true"></span>{t("Todo")}</span>
  <span class="item"><span class="mark dot" aria-hidden="true"></span>{t("일정")}</span>
</p>

<style>
  .legend {
    display: flex;
    flex: none;
    align-items: center;
    gap: 10px;
    margin: 0;
    color: var(--pn-text-subtle);
    font-size: 11.5px;
    font-weight: 600;
    line-height: 16px;
    white-space: nowrap;
  }

  .item {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }

  .mark {
    box-sizing: border-box;
    flex: none;
    width: 10px;
    height: 10px;
  }

  .box {
    border: 1.5px solid var(--pn-accent-line);
    border-radius: 3px;
    background: var(--pn-surface);
  }

  .dot {
    border: 1px solid var(--pn-accent-line);
    border-radius: 999px;
    background: var(--pn-accent-soft);
  }
</style>
