import type { ReactNode } from 'react';

export interface QuickItem {
  name: string;
  value: string;
  disabled?: boolean;
  run: () => void;
}

/** 設定の「基本」。1〜7鍵のそれぞれで、よく変えるものを1つずつ変える */
export function QuickOptions({ items, hiSpeed }: { items: readonly QuickItem[]; hiSpeed: ReactNode }) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">基本</h2>
        <span className="panel-sub">鍵盤を押すと、その列の設定が変わります。今のハイスピード: <strong>{hiSpeed}</strong></span>
      </div>
      <div className="quick-options">
        {items.map((item, i) => (
          <button key={i} className={`quick-option ${i % 2 === 1 ? 'black' : ''}`} disabled={item.disabled} onClick={item.run}>
            <small>{i + 1}鍵</small>
            <span>{item.name}</span>
            <strong>{item.value}</strong>
          </button>
        ))}
      </div>
    </div>
  );
}
