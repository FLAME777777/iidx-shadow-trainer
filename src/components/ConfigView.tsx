import type { Dispatch, SetStateAction } from 'react';
import { ALL_JUDGE_KINDS } from '../engine/mediaStore';
import type { CoverMediaAsset, JudgeKind, JudgeSkinAsset, PlaySettings } from '../engine/types';
import { FilePick } from './FilePick';
import { LicensePanel } from './LicensePanel';
import { LanePanel } from './settings/LanePanel';
import { NoteLookPanel } from './settings/NoteLookPanel';

export interface ConfigViewProps {
  settings: PlaySettings;
  suddenMedia: CoverMediaAsset | null;
  liftMedia: CoverMediaAsset | null;
  judgeSkins: Partial<Record<JudgeKind, JudgeSkinAsset>>;
  mediaError: string | null;
  onUpdateSettings: Dispatch<SetStateAction<PlaySettings>>;
  onUploadCoverMedia: (slot: 'sudden' | 'lift', file: File) => void;
  onClearCoverMedia: (slot: 'sudden' | 'lift') => void;
  onUploadJudgeSkin: (kind: JudgeKind, file: File) => void;
  onClearJudgeSkin: (kind: JudgeKind) => void;
}

/** プレイ環境。長いあいだ変えない、見た目の設定の正本（SET-001） */
export function ConfigView({ settings, suddenMedia, liftMedia, judgeSkins, mediaError, onUpdateSettings, onUploadCoverMedia, onClearCoverMedia, onUploadJudgeSkin, onClearJudgeSkin }: ConfigViewProps) {
  return (
    <div className="home-stack">
      <div className="two-col-panels">
        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">画面</h2>
          </div>
          <div className="sound-row">
            <span>プレイサイド</span>
            <div className="inline-row">
              {(['1P', '2P'] as const).map((side) => (
                <button
                  key={side}
                  className={`pill ${settings.side === side ? 'active' : ''}`}
                  style={{ padding: '5px 14px' }}
                  onClick={() => onUpdateSettings((s) => ({ ...s, side }))}
                >
                  {side}（{side === '1P' ? '左レーン' : '右レーン'}）
                </button>
              ))}
            </div>
          </div>

          <div className="sound-row">
            <span>モードセレクトの見た目</span>
            <div className="inline-row">
              {([['screen', '別の画面にする'], ['overlay', 'タイトルに重ねる']] as const).map(([id, label]) => (
                <button key={id} className={`pill ${settings.menuStyle === id ? 'active' : ''}`} onClick={() => onUpdateSettings((s) => ({ ...s, menuStyle: id }))}>{label}</button>
              ))}
            </div>
          </div>

          <div className="sound-row">
            <div>
              <div>プレイ中の映像（BGA）</div>
              <div className="bind-desc">曲に付いている映像や画像を、レーンの横に出します。動画は、PC の動画の機能で再生できる形式だけ映ります。</div>
            </div>
            <div className="inline-row">
              {([['all', '画像と動画'], ['images', '画像だけ'], ['off', '出さない']] as const).map(([id, label]) => (
                <button key={id} className={`pill ${settings.bga === id ? 'active' : ''}`} onClick={() => onUpdateSettings((s) => ({ ...s, bga: id }))}>{label}</button>
              ))}
            </div>
          </div>

          <div className="sound-row">
            <div>
              <div>選曲での試し聞き</div>
              <div className="bind-desc">試し聞き用の音が付いている曲だけ鳴ります。</div>
            </div>
            <label className="toggle-chip"><input type="checkbox" checked={settings.previewEnabled} onChange={(e) => onUpdateSettings((s) => ({ ...s, previewEnabled: e.target.checked }))} />鳴らす</label>
          </div>
        </div>

        <div className="panel">
          <div className="panel-header">
            <h2 className="panel-title">壁型 SUDDEN+ / LIFT 背景（画像・動画対応）</h2>
            <span className="panel-sub">ローカル IndexedDB 保存</span>
          </div>

          <div className="sound-row">
            <div>
              <div>SUDDEN+ 壁カバー</div>
              <div className="bind-desc">
                {suddenMedia
                  ? `${suddenMedia.kind === 'video' ? '[動画]' : '[画像]'} ${suddenMedia.name}`
                  : '標準ダークシャッター'}
              </div>
            </div>
            <div className="inline-row">
              <FilePick focusable label="画像/動画を選択" accept="image/*,video/mp4,video/webm" onPick={([file]) => onUploadCoverMedia('sudden', file)} />
              {suddenMedia && (
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => onClearCoverMedia('sudden')}
                >
                  解除
                </button>
              )}
            </div>
          </div>

          <div className="sound-row">
            <div>
              <div>LIFT 壁カバー</div>
              <div className="bind-desc">
                {liftMedia
                  ? `${liftMedia.kind === 'video' ? '[動画]' : '[画像]'} ${liftMedia.name}`
                  : '標準ダーク土台'}
              </div>
            </div>
            <div className="inline-row">
              <FilePick focusable label="画像/動画を選択" accept="image/*,video/mp4,video/webm" onPick={([file]) => onUploadCoverMedia('lift', file)} />
              {liftMedia && (
                <button
                  className="btn btn-sm btn-danger"
                  onClick={() => onClearCoverMedia('lift')}
                >
                  解除
                </button>
              )}
            </div>
          </div>

          {mediaError && <div className="error-text">{mediaError}</div>}
        </div>
      </div>

      <div className="panel">
        <div className="panel-header">
          <h2 className="panel-title">自作判定文字スキン（透過PNG / WebP・IndexedDB保存）</h2>
          <span className="panel-sub">
            「判定・表示の詳しい設定」で「自作画像スキン」を選ぶと反映（未登録の項目は文字で出ます）
          </span>
        </div>
        <div className="color-grid">
          {ALL_JUDGE_KINDS.map((kind) => {
            const asset = judgeSkins[kind];
            return (
              <div key={kind} className="sound-row" style={{ marginBottom: 0 }}>
                <div>
                  <div style={{ fontWeight: 700, fontSize: 13 }}>{kind}</div>
                  <div className="bind-desc">{asset ? asset.name : '未登録（テキスト）'}</div>
                </div>
                <div className="inline-row">
                  <FilePick focusable label="読込" accept="image/png,image/webp,image/gif,image/jpeg" onPick={([file]) => onUploadJudgeSkin(kind, file)} />
                  {asset && (
                    <button
                      className="btn btn-sm btn-danger"
                      onClick={() => onClearJudgeSkin(kind)}
                    >
                      削除
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <LanePanel settings={settings} setSettings={onUpdateSettings} locked={false} />
      <NoteLookPanel settings={settings} setSettings={onUpdateSettings} />
      <LicensePanel />
    </div>
  );
}
