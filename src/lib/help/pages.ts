/**
 * 사용법 안내의 항목을 장으로 나눈다. 항목은 차례대로, 들어갈 수 있는 가장 앞의 장에 놓는다.
 * `fits`는 그 항목들이 한 장에 서로 만나지 않고 놓이는지 답한다. 혼자서도 놓이지 않는 항목은 혼자 한 장을 쓴다.
 */
export function packPages<T>(items: readonly T[], limit: number, fits: (page: T[]) => boolean): T[][] {
  const pages: T[][] = [];
  for (const item of items) {
    const at = pages.findIndex((page) => page.length < limit && fits([...page, item]));
    if (at < 0) pages.push([item]);
    else pages[at] = [...pages[at], item];
  }
  return pages;
}

/**
 * 한 장에 `limit`개까지 놓아 장 수를 구한 뒤, 그 장 수에 고르게 나눈 개수로 다시 나눈다.
 * 마지막 장에 한두 개만 남는 것을 줄인다. 고르게 나눠서 장이 늘어나면 처음 나눈 것을 쓴다.
 */
export function packEvenPages<T>(items: readonly T[], limit: number, fits: (page: T[]) => boolean): T[][] {
  const rough = packPages(items, limit, fits);
  if (rough.length === 0) return rough;
  const even = packPages(items, Math.max(1, Math.ceil(items.length / rough.length)), fits);
  return even.length <= rough.length ? even : rough;
}
