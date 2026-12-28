import { useEffect, useState } from 'react';
import { libraryChanged } from '../engine/bms/library';
import { loadChosen } from '../engine/bms/tableLoader';
import { TABLE_GROUPS, TABLE_PRESETS, UNREADABLE_TABLES } from '../engine/bms/tablePresets';
import type { TableGroup } from '../engine/bms/tablePresets';
import { listTables, loadChoice, saveChoice } from '../engine/bms/tableStore';

const SLST = TABLE_PRESETS.filter((t) => t.group === 'slst').map((t) => t.url);

interface TableChooserProps {
  initial: readonly string[];
  first: boolean;
  onClose: () => void;
}

/** リストのうち、どの難易度表を入れるかを選ぶ画面。決めるまで、どこからも読み込まない */
export function TableChooser({ initial, first, onClose }: TableChooserProps) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set(initial));
  const [error, setError] = useState<string | null>(null);
  const toggle = (url: string) => {
    const next = new Set(chosen);
    if (!next.delete(url)) next.add(url);
    setChosen(next);
  };
  const removed = TABLE_PRESETS.filter((t) => initial.includes(t.url) && !chosen.has(t.url));
  const decide = async () => {
    try {
      await saveChoice(TABLE_PRESETS.map((t) => t.url).filter((u) => chosen.has(u)));
      loadChosen();
      libraryChanged();
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="難易度表を選ぶ">
      <div className="modal-card">
        <div className="modal-header">
          <strong>使う BMS 難易度表を選んでください</strong>
          <span className="inline-row">
            <button className="btn btn-sm" onClick={() => setChosen(new Set(TABLE_PRESETS.filter((t) => t.recommended).map((t) => t.url)))}>おすすめ</button>
            <button className="btn btn-sm" onClick={() => setChosen(new Set(TABLE_PRESETS.map((t) => t.url)))}>すべて選ぶ</button>
            <button className="btn btn-sm" onClick={() => setChosen(new Set())}>すべて外す</button>
          </span>
        </div>
        <p className="panel-sub">
          選んだ表だけを、公開元からこの端末に読み込みます。後から「BMS 選曲」で、1つずつ足したり外したりできます。BMS を使わないなら、1つも選ばなくてかまいません。
        </p>
        {(Object.keys(TABLE_GROUPS) as TableGroup[]).map((group) => (
          <fieldset key={group} className="table-group">
            <legend>{TABLE_GROUPS[group]}</legend>
            {TABLE_PRESETS.filter((t) => t.group === group).map((t) => (
              <label key={t.url} className="table-choice">
                <input type="checkbox" checked={chosen.has(t.url)} onChange={() => toggle(t.url)} />
                <span>
                  {t.symbol} {t.name}
                  <span className="panel-sub">{t.note}</span>
                </span>
              </label>
            ))}
            {group === 'slst' && chosen.has(SLST[0]) && SLST.slice(1).some((u) => chosen.has(u)) && (
              <p className="panel-sub">統合版と単独の表の両方が選ばれています。同じ譜面が両方の一覧に出ますが、能力の推定では1つとして数えます。</p>
            )}
            {UNREADABLE_TABLES.filter((t) => t.group === group).map((t) => (
              <div key={t.page} className="table-choice off">
                <span aria-hidden="true">—</span>
                <span>
                  {t.symbol} <a href={t.page} target="_blank" rel="noreferrer noopener">{t.name}</a>
                  <span className="panel-sub">{t.note}</span>
                </span>
              </div>
            ))}
          </fieldset>
        ))}
        {error && <div className="error-text" role="alert">{error}</div>}
        <div className="modal-footer">
          <span className="panel-sub">{removed.length > 0 && `外す表: ${removed.map((t) => t.name).join('、')}`}</span>
          <span className="inline-row">
            <button className="btn" onClick={onClose}>{first ? 'あとで決める' : 'やめる'}</button>
            <button className="btn btn-primary" onClick={() => void decide()}>{chosen.size === 0 ? '表を使わない' : `この ${chosen.size} 個にする`}</button>
          </span>
        </div>
      </div>
    </div>
  );
}

/** まだ選んでいない人にだけ、選ぶ画面を出す。前から使っている人には、今ある表に印を付けて出す */
export function FirstTableChoice() {
  const [initial, setInitial] = useState<readonly string[] | null>(null);
  useEffect(() => {
    let alive = true;
    void Promise.all([loadChoice(), listTables()])
      .then(([choice, tables]) => {
        if (!alive || choice) return;
        const have = TABLE_PRESETS.filter((t) => tables.some((x) => x.source === t.url));
        setInitial((have.length > 0 ? have : TABLE_PRESETS.filter((t) => t.recommended)).map((t) => t.url));
      })
      .catch(() => {
        // 保存領域を使えない環境では、表なしで動かす
      });
    return () => {
      alive = false;
    };
  }, []);
  return initial && <TableChooser first initial={initial} onClose={() => setInitial(null)} />;
}
