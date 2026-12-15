// One page-wide signal: when any post, reply, like, hide or signature starts, every earlier error
// clears, so an old error never sits next to a later success.
const EVENT = "sidenotes:action";
export const announceAction = (from: symbol) => dispatchEvent(new CustomEvent(EVENT, { detail: from }));
export const onAction = (fn: (from: symbol) => void) => {
  const h = (e: Event) => fn((e as CustomEvent<symbol>).detail);
  addEventListener(EVENT, h);
  return () => removeEventListener(EVENT, h);
};
