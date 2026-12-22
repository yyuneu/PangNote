import "./lib/styles/app.css";

import { mount } from "svelte";
import App from "./App.svelte";
import { startDefaultFont } from "./lib/defaultFont";
import { language } from "./lib/i18n";
import { startMotion } from "./lib/motion/preference";
import { startTheme } from "./lib/theme/store";

const target = document.getElementById("app");
if (!target) {
  throw new Error("#app 요소를 찾을 수 없다");
}

// 화면 읽기 프로그램이 맞는 언어로 읽는다.
document.documentElement.lang = language;
// 테마를 먼저 입힌다. 저장된 테마를 읽는 동안 창은 숨겨져 있다(revealWhenReady가 기다린다).
startTheme();
// 기본 글꼴도 창이 보이기 전에 입힌다.
startDefaultFont();
// 움직임 설정도 첫 화면이 나타나기 전에 정한다.
startMotion();
mount(App, { target });

// 측정용 빌드에서만 포함된다. 일반 빌드에서는 조건이 거짓으로 고정되어 번들에서 제거된다.
if (import.meta.env.MODE === "bench") {
  void import("./bench").then((bench) => bench.runBenchIfRequested());
}
