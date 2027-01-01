import { useMemo, useState } from 'react';
import { generateChart } from '../engine/generator';
import { SHARE_PREFIX } from '../engine/identity';
import { decodeShareCode, encodeShareCode } from '../engine/share';
import type { DecodedShareResult } from '../engine/share';
import { analyzeGenerated } from '../engine/traitGenerator';
import type { GeneratorConfig, SavedChartItem } from '../engine/types';
import { copyText } from '../platform/files';
import { TraitTagList } from './ChartTraits';

interface SavedViewProps {
  savedCharts: SavedChartItem[];
  onStartTraining: () => void;
  onLoadSavedChart: (item: SavedChartItem) => void;
  onLoadSharedChart: (decoded: DecodedShareResult) => void;
  onDeleteSavedChart: (id: string) => void;
}

/** 保存した設定と、受け取った共有コード */
export function SavedView({ savedCharts, onStartTraining, onLoadSavedChart, onLoadSharedChart, onDeleteSavedChart }: SavedViewProps) {
  const [importCode, setImportCode] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleImportSubmit = () => {
    setImportError(null);
    try {
      const decoded = decodeShareCode(importCode);
      onLoadSharedChart(decoded);
    } catch (err) {
      setImportError(err instanceof Error ? err.message : '共有コードの読み込みに失敗しました。');
    }
  };

  const handleCopySavedCode = async (item: SavedChartItem) => {
    const code = encodeShareCode(item.config, item.title, item.comment, {
      placement: item.placement,
      placementSeed: item.placementSeed,
      playbackRate: item.playbackRate,
    });
    try {
      await copyText(code);
      setCopiedId(item.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      window.prompt('共有コードをコピーしてください:', code);
    }
  };

  return (
    <div className="home-stack">
      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">共有コード（{SHARE_PREFIX}...）から譜面を読み込む</h2>
          <span className="panel-sub">個人情報・ログイン不要／配置・速度倍率も再現</span>
        </div>
        <div className="inline-row">
          <input
            type="text"
            className="text-input"
            placeholder={`${SHARE_PREFIX}... の共有コードをここに貼り付け`}
            value={importCode}
            onChange={(e) => setImportCode(e.target.value)}
          />
          <button className="btn btn-primary" onClick={handleImportSubmit}>
            読み込んでプレイ
          </button>
        </div>
        {importError && <div className="error-text">{importError}</div>}
      </div>

      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">保存済みマイ譜面一覧（ブラウザ内ローカル保存）</h2>
          <button className="btn btn-sm btn-primary" onClick={onStartTraining}>
            自動生成で新しく作る
          </button>
        </div>
        {savedCharts.length === 0 ? (
          <p className="panel-sub">
            まだ保存された譜面はありません。自動生成の「くわしい条件」の中の「保存・共有」から登録できます。
          </p>
        ) : (
          <div className="saved-list">
            {savedCharts.map((item) => (
              <div key={item.id} className="saved-item">
                <div>
                  <div className="saved-title">{item.title}</div>
                  <SavedChartTags config={item.config} />
                  {item.comment && <div className="saved-comment">{item.comment}</div>}
                  <div className="saved-meta">
                    Lv.{item.config.level} / BPM {item.config.bpm} / 密度 {item.config.density} n/s
                    {item.placement ? ` / ${item.placement.toUpperCase()}` : ''}
                    {item.playbackRate ? ` / ${item.playbackRate.toFixed(2)}x` : ''}
                    {' / '}Seed {item.config.seed}
                  </div>
                </div>
                <div className="inline-row">
                  <button
                    className="btn btn-sm btn-primary"
                    onClick={() => onLoadSavedChart(item)}
                  >
                    ロードして練習
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() => void handleCopySavedCode(item)}
                  >
                    {copiedId === item.id ? 'コピー完了!' : '共有コードコピー'}
                  </button>
                  <button
                    className="btn btn-sm btn-danger"
                    onClick={() => onDeleteSavedChart(item.id)}
                  >
                    削除
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/** 選曲用のタグは、配置・倍率に左右されない正規配置・1.00倍で求める。 */
function SavedChartTags({ config }: { config: GeneratorConfig }) {
  const traits = useMemo(() => analyzeGenerated(generateChart(config)), [config]);
  return <TraitTagList traits={traits} />;
}
