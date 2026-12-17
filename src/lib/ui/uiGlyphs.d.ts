declare module "virtual:ui-glyphs" {
  /** 창의 종류마다 화면에 나올 수 있는 글자다. 빌드할 때 모은다(vite.config.ts). */
  const glyphs: Record<"main" | "sticky" | "calendar" | "seneca", string>;
  export default glyphs;
}
