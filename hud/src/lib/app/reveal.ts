/** Ref callback: brings the thing a notification points to into view when it first appears. */
export function reveal(el: HTMLElement | null) {
  if (!el || el.dataset.seen) return;
  el.dataset.seen = "1";
  requestAnimationFrame(() => el.scrollIntoView({ block: "center" }));
}
