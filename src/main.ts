import { mount } from "svelte";
import App from "./App.svelte";

const target = document.getElementById("app");
if (!target) {
  throw new Error("#app 요소를 찾을 수 없다");
}

mount(App, { target });
