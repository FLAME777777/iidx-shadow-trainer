import { describe, expect, it, vi } from 'vitest';
import { LiveStore } from '../../liveStore';

describe('LiveStore', () => {
  it('値が変わったときだけ知らせ、やめたら知らせない', () => {
    const store = new LiveStore(1);
    const listener = vi.fn();
    const stop = store.subscribe(listener);
    store.set(1);
    expect(listener).not.toHaveBeenCalled();
    store.set((prev) => prev + 1);
    expect(store.get()).toBe(2);
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    store.set(5);
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
