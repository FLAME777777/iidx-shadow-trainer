import { useState, useSyncExternalStore } from 'react';
import type { ReactNode } from 'react';

/**
 * プレイ中に絶えず変わる値の置き場。
 * App の state に置くと、更新のたびに画面全体を作り直してフレームが落ちるため、使う部品だけを更新する。
 */
export class LiveStore<T> {
  private value: T;
  private readonly listeners = new Set<() => void>();

  constructor(value: T) {
    this.value = value;
  }

  public readonly get = (): T => this.value;

  public readonly set = (next: T | ((prev: T) => T)): void => {
    const value = typeof next === 'function' ? (next as (prev: T) => T)(this.value) : next;
    if (Object.is(value, this.value)) return;
    this.value = value;
    for (const listener of this.listeners) listener();
  };

  public readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

export const useLiveStore = <T,>(initial: () => T): LiveStore<T> =>
  useState(() => new LiveStore(initial()))[0];

/** store の値（pick があればその結果）が変わったときだけ、中身を描き直す */
export function Live<T, U = T>({
  store,
  pick,
  children,
}: {
  store: LiveStore<T>;
  pick?: (value: T) => U;
  children: (value: U) => ReactNode;
}): ReactNode {
  const value = useSyncExternalStore(store.subscribe, () =>
    pick ? pick(store.get()) : (store.get() as unknown as U)
  );
  return children(value);
}
