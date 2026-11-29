import "./lib/styles/app.css";

import { mount } from "svelte";
import App from "./App.svelte";

const target = document.getElementById("app");
if (!target) {
  throw new Error("#app 요소를 찾을 수 없다");
}

mount(App, { target });

// 측정용 빌드에서만 포함된다. 일반 빌드에서는 조건이 거짓으로 고정되어 번들에서 제거된다.
if (import.meta.env.MODE === "bench") {
  void import("./bench").then((bench) => bench.runBenchIfRequested());
}
