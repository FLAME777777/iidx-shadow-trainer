/** ほかのタブや窓へ切り替えて、この画面から離れたときに呼ばれる */
type Watch = (listener: () => void) => () => void;

const watchPage: Watch = (listener) => {
  const onChange = () => {
    if (document.hidden) listener();
  };
  document.addEventListener('visibilitychange', onChange);
  return () => document.removeEventListener('visibilitychange', onChange);
};
let watch = watchPage;

/** PC版の窓は、最小化しても document.hidden が変わらないので、差し替える */
export function setLeavingWatch(next: Watch | null): void {
  watch = next ?? watchPage;
}
export const onLeaving: Watch = (listener) => watch(listener);
