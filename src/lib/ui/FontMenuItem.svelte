<script lang="ts">
  import ChevronRight from "@lucide/svelte/icons/chevron-right";
  import Type from "@lucide/svelte/icons/type";

  import { t } from "../i18n";
  import { cachedFonts, findFont, loadFonts } from "../fonts";
  import type { FontFamily } from "../ipc/notes";

  let {
    value,
    disabled = false,
    onopen,
  }: {
    /** 이 메모의 글꼴이다. `null`이면 기본 글꼴이다. */
    value: string | null;
    disabled?: boolean;
    /** 글꼴을 고르는 화면을 연다. */
    onopen: () => void;
  } = $props();

  let fonts = $state<FontFamily[] | null>(cachedFonts());

  // 고른 글꼴의 한국어 이름을 보이려면 목록이 필요하다. 기본 글꼴이면 글꼴 화면을 열 때 읽는다.
  $effect(() => {
    if (value === null || fonts !== null) return;
    void loadFonts()
      .then((list) => (fonts = list))
      .catch(() => {});
  });

  const label = $derived(value === null ? t("기본 글꼴") : ((fonts && findFont(fonts, value)?.name) ?? value));
</script>

<!-- 더보기 메뉴의 글꼴 항목이다. 누르면 메뉴가 글꼴을 고르는 화면으로 바뀐다. -->
<button
  type="button"
  class="menu-item"
  role="menuitem"
  data-keep-open
  aria-haspopup="true"
  {disabled}
  onclick={onopen}
>
  <Type size={16} />
  {t("글꼴")}
  <span class="menu-value">{label}</span>
  <ChevronRight size={14} />
</button>
