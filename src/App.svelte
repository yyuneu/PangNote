<script lang="ts">
  import { invoke } from "@tauri-apps/api/core";

  type AppInfo = {
    version: string;
    tauriVersion: string;
  };

  // Phase 1 초기 구성 확인용 화면이다. 프론트엔드와 Rust 코어의 IPC 연결만 검증한다.
  let info = $state<AppInfo | null>(null);
  let error = $state<string | null>(null);

  $effect(() => {
    invoke<AppInfo>("app_info")
      .then((result) => {
        info = result;
      })
      .catch((cause: unknown) => {
        error = String(cause);
      });
  });
</script>

<main>
  <h1>pangnote</h1>
  {#if info}
    <p>앱 버전 {info.version} · Tauri {info.tauriVersion}</p>
  {:else if error}
    <p role="alert">Rust 코어 호출 실패: {error}</p>
  {:else}
    <p>Rust 코어 연결 확인 중</p>
  {/if}
</main>

<style>
  main {
    padding: 24px;
    font-family: system-ui, sans-serif;
  }
</style>
