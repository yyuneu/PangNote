/**
 * 날짜 선택기에 나오는 글자다. 글꼴은 글자 범위별 조각으로 나뉘어 있어서(app.css) 화면에 처음 나온 글자의
 * 조각을 그때 불러온다. 달력을 처음 열 때 조각을 불러오면 열리는 움직임 도중에 글자가 바뀌며 끊겨 보인다.
 */
export const DATE_PICKER_GLYPHS =
  "날짜를 골라 주세요 오늘 삭제 취소 적용 이전 다음 달 년 월 일 화 수 목 금 토 항목 개 0123456789 D-Day D+ ·()";

let warmed = false;

/**
 * 창이 한가할 때 날짜 선택기의 글자 조각을 한 번 미리 불러 둔다. 창마다 한 번만 실행하고, 실패해도 무시한다.
 * 불러오지 못해도 달력을 열 때 다시 불러오므로 동작에는 영향이 없다.
 */
export function warmDatePicker(): void {
  if (warmed || typeof document === "undefined" || !document.fonts?.load) return;
  warmed = true;
  const run = (): void => {
    const family = getComputedStyle(document.documentElement).getPropertyValue("--pn-font").trim();
    if (!family) return;
    document.fonts.load(`700 16px ${family}`, DATE_PICKER_GLYPHS).catch(() => {});
  };
  if (typeof requestIdleCallback === "function") requestIdleCallback(run, { timeout: 2000 });
  else setTimeout(run, 500);
}
