<script lang="ts">
  import Plus from "@lucide/svelte/icons/plus";

  import { t } from "../i18n";
  import illustration from "../../assets/empty-notes.png";

  let { oncreate, disabled = false }: { oncreate: () => void; disabled?: boolean } = $props();
</script>

<div class="wrap">
  <section class="card">
    <img src={illustration} alt="" width="200" height="174" />
    <h2>{t("아직 메모가 없어요")}</h2>
    <p>{t("새 메모를 만들어보세요!")}</p>
    <button type="button" class="pn-button-primary" {disabled} onclick={oncreate}>
      <Plus size={18} />
      {t("새 메모 작성")}
    </button>
  </section>
</div>

<style>
  .wrap {
    display: grid;
    flex: 1;
    place-items: center;
    padding: 24px;
  }

  .card {
    display: flex;
    flex-direction: column;
    align-items: center;
    width: min(320px, 100%);
    padding: 32px 28px 28px;
    border: 1px solid var(--pn-border);
    border-radius: 28px;
    background: linear-gradient(180deg, var(--pn-app-pane), var(--pn-hover));
    box-shadow: var(--pn-shadow-md);
    text-align: center;
    animation: rise-soft 0.6s var(--pn-ease-soft) backwards;
  }

  .card > * {
    animation: rise-soft 0.6s var(--pn-ease-soft) backwards;
  }

  .card > :nth-child(1) {
    animation: dot-in 0.7s var(--pn-ease-spring) 120ms backwards;
  }

  .card > :nth-child(2) {
    animation-delay: 220ms;
  }

  .card > :nth-child(3) {
    animation-delay: 280ms;
  }

  .card > :nth-child(4) {
    animation-delay: 340ms;
  }

  img {
    display: block;
    margin-bottom: 20px;
  }

  h2 {
    margin: 0;
    font-size: 22px;
    font-weight: 700;
    letter-spacing: -0.01em;
  }

  p {
    margin: 6px 0 22px;
    color: var(--pn-text-subtle);
    font-size: 15px;
  }

  .pn-button-primary {
    width: 100%;
    height: 44px;
    border-radius: 14px;
    font-size: 15px;
  }
</style>
