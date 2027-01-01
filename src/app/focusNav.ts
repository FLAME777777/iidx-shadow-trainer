/**
 * 自分で動きを決めていない画面を、コントローラーだけで動かす（NAV-004）。
 * 皿で、押せるものを順に選ぶ。1・3・5・7鍵で押し、2鍵で戻る。4鍵と6鍵は、選択欄や目盛りの値を変える
 */
const CAN = 'button:not(:disabled), a[href], input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea, summary, [role="button"][tabindex]';
const MARK = 'pad-focus';

/** いちばん手前に開いているもの */
const scope = (): Element | null =>
  [...document.querySelectorAll('.modal-card, .replay-view')].at(-1) ?? document.querySelector('.settings-overlay, [data-pad-scope]') ?? document.querySelector('.home-container') ?? document.querySelector('.control-section');

const visible = (el: HTMLElement): boolean => el.getClientRects().length > 0 && !el.closest('[inert]');
const choices = (root: Element): HTMLElement[] => {
  // モードを選ぶ画面では、見出しのタブより先にモードを選ぶ
  const first = root.querySelector('[data-pad-first]');
  const all = [...root.querySelectorAll<HTMLElement>(CAN)].filter(visible);
  return first ? [...all.filter((e) => first.contains(e)), ...all.filter((e) => !first.contains(e))] : all;
};

let marked: HTMLElement | null = null;
function mark(el: HTMLElement): void {
  marked?.classList.remove(MARK);
  marked = el;
  el.classList.add(MARK);
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'center', behavior: 'smooth' });
}

export function turnFocus(by: 1 | -1): void {
  const root = scope();
  if (!root) return;
  const list = choices(root);
  if (list.length === 0) return;
  const at = list.indexOf((document.activeElement as HTMLElement) ?? marked!);
  const next = at < 0 ? (marked && list.includes(marked) ? list.indexOf(marked) + by : 0) : at + by;
  mark(list[(next + list.length) % list.length]);
}

function step(el: HTMLElement, by: 1 | -1): boolean {
  if (el instanceof HTMLSelectElement) {
    const next = Math.min(el.options.length - 1, Math.max(0, el.selectedIndex + by));
    if (next === el.selectedIndex) return true;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(el, el.options[next].value);
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  if (el instanceof HTMLInputElement && (el.type === 'range' || el.type === 'number')) {
    const was = el.value;
    if (by > 0) el.stepUp();
    else el.stepDown();
    const next = el.value;
    if (next === was) return true;
    // React は、値が変わったことを自分で見比べる。元に戻してから、書き込んだことにする
    el.value = was;
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  return false;
}

/** 皿で選んであるボタンがあれば、押す */
export function pressMarked(): boolean {
  const root = scope();
  if (!root || !marked || !root.contains(marked) || !choices(root).includes(marked)) return false;
  marked.click();
  return true;
}

/** back は、画面を1つ戻る。閉じるものが開いていれば、それを先に閉じる */
export function pressFocus(lane: number, back: () => void): void {
  const root = scope();
  const list = root ? choices(root) : [];
  const el = list.find((e) => e === document.activeElement) ?? list.find((e) => e === marked);
  if (lane === 2) return back();
  if (!el) return list.length > 0 ? mark(list[0]) : undefined;
  if (lane === 4 || lane === 6) return void step(el, lane === 6 ? 1 : -1);
  if (el instanceof HTMLSelectElement) return void step(el, 1);
  el.click();
}
