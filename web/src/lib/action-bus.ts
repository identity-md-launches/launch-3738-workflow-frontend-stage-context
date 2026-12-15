// One page-wide signal: when any post, reply, like, hide, signature or reply box starts, every
// earlier error clears, so an old error never sits next to a later success.
const EVENT = "sidenotes:action";
let seq = 0;
/** Announces a new action and returns its number; the newest action has the highest number. */
export const announceAction = (from: symbol): number => {
  const n = ++seq;
  dispatchEvent(new CustomEvent(EVENT, { detail: from }));
  return n;
};
/** The number of the action that started most recently. */
export const latestAction = () => seq;
export const onAction = (fn: (from: symbol) => void) => {
  const h = (e: Event) => fn((e as CustomEvent<symbol>).detail);
  addEventListener(EVENT, h);
  return () => removeEventListener(EVENT, h);
};
