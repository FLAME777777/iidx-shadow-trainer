import type { Dispatch, SetStateAction } from 'react';
import { SHARE_PREFIX } from '../../engine/identity';
import type { GeneratorConfig, PlaySettings } from '../../engine/types';
import { PLACEMENT_OPTIONS } from '../placementOptions';

interface SharePanelProps {
  genConfig: GeneratorConfig;
  settings: PlaySettings;
  saveTitle: string;
  setSaveTitle: Dispatch<SetStateAction<string>>;
  saveComment: string;
  setSaveComment: Dispatch<SetStateAction<string>>;
  handleSaveCurrentChart: () => void;
  handleCopyShareCode: () => Promise<void>;
  shareFeedback: string | null;
  generatedShareCode: string;
}

/** 今の譜面の保存と、共有コードの発行 */
export function SharePanel({
  genConfig,
  settings,
  saveTitle,
  setSaveTitle,
  saveComment,
  setSaveComment,
  handleSaveCurrentChart,
  handleCopyShareCode,
  shareFeedback,
  generatedShareCode,
}: SharePanelProps) {
  const activePlacementInfo = PLACEMENT_OPTIONS.find((p) => p.id === settings.placement);
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">現在の譜面を保存・共有コード（{SHARE_PREFIX}...）発行</h2>
        <span className="panel-sub">
          Seed {genConfig.seed} / 配置({activePlacementInfo?.label})・
          {settings.playbackRate.toFixed(2)}x 同梱
        </span>
      </div>
      <div className="share-box" style={{ marginTop: 0 }}>
        <input
          type="text"
          className="text-input"
          placeholder="譜面タイトル（例：苦手な連皿 Lv.8）"
          value={saveTitle}
          onChange={(e) => setSaveTitle(e.target.value)}
        />
        <input
          type="text"
          className="text-input"
          placeholder="一言コメント（例：H-RANや0.90xで段階練習）"
          value={saveComment}
          onChange={(e) => setSaveComment(e.target.value)}
        />
        <div className="inline-row">
          <button className="btn btn-primary" onClick={handleSaveCurrentChart}>
            マイ譜面へ保存
          </button>
          <button className="btn" onClick={() => void handleCopyShareCode()}>
            共有コード（{SHARE_PREFIX}...）を発行・コピー
          </button>
        </div>
        {shareFeedback && <div className="status-ok">{shareFeedback}</div>}
        {generatedShareCode && (
          <div>
            <div className="info-hint" style={{ marginBottom: 4 }}>
              発行された共有コード（ホーム画面の「保存・共有譜面」へ貼ると配置・速度倍率も含めて再現できます）:
            </div>
            <textarea
              className="code-preview"
              readOnly
              value={generatedShareCode}
              onFocus={(e) => e.currentTarget.select()}
            />
          </div>
        )}
      </div>
    </div>
  );
}
