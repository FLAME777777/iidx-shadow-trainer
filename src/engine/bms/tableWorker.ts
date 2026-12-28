import { loadTable } from './difficultyTable';
import { saveTable, seedDefaultTables, updateOldTables } from './tableStore';
import type { SeedProgress } from './tableStore';

/** 表は最大で約7MBある。画面とプレイを止めないよう、取得・解釈・保存はすべてここで行う */
export type TableRequest = { kind: 'seed' } | { kind: 'load'; url: string };

const scope = self as unknown as { postMessage(m: SeedProgress): void; onmessage: ((e: MessageEvent<TableRequest>) => void) | null };

scope.onmessage = ({ data }) => {
  if (data.kind === 'seed') {
    const report = (p: SeedProgress) => scope.postMessage(p);
    seedDefaultTables(report)
      .then(() => updateOldTables(report))
      .catch(() => {
        // 保存領域を使えない環境では、表なしで動かす
      });
    return;
  }
  const { url } = data;
  scope.postMessage({ url, state: 'loading' });
  loadTable(url)
    .then(saveTable)
    .then(
      () => scope.postMessage({ url, state: 'done' }),
      (e: unknown) => scope.postMessage({ url, state: 'failed', error: e instanceof Error ? e.message : String(e) })
    );
};
