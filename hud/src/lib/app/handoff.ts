/** Passes one value to the page a link opens (kept out of the address bar): a drafted question for Ask, a note to show on the Deck's map. */
type Key = "ask" | "map";
export function handOff(key: Key, value: string) {
  try { sessionStorage.setItem(`sb-${key}`, value); } catch { /* storage blocked: the page simply opens empty */ }
}
export function takeHandOff(key: Key): string | null {
  try {
    const v = sessionStorage.getItem(`sb-${key}`);
    sessionStorage.removeItem(`sb-${key}`);
    return v;
  } catch { return null; }
}
