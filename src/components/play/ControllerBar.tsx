import type { Dispatch, SetStateAction } from 'react';
import type { SavedFrameReport } from '../../engine/frameReports';
import { codeName } from '../../engine/keyboard';
import type { KeyboardMapping } from '../../engine/keyboard';
import type { PlaySettings, TimingDiagnosticsSnapshot } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import { FrameReportNote } from '../FrameReportNote';

interface ControllerBarProps {
  connectedGamepad: string | null;
  setShowControllerModal: Dispatch<SetStateAction<boolean>>;
  diagnosticsStore: LiveStore<TimingDiagnosticsSnapshot>;
  settings: PlaySettings;
  frameReports: SavedFrameReport[];
  isPlaying: boolean;
  keyboardMapping: KeyboardMapping;
}

/** 画面の下の、コントローラーの状態と操作の一覧 */
export function ControllerBar({
  connectedGamepad,
  setShowControllerModal,
  diagnosticsStore,
  settings,
  frameReports,
  isPlaying,
  keyboardMapping,
}: ControllerBarProps) {
  return (
    <footer className="controller-bar">
      <div className="controller-status">
        <span className={`status-dot ${connectedGamepad ? 'connected' : ''}`} />
        <span>
          Controller:{' '}
          <strong>
            {connectedGamepad ?? 'なし（キーボードで遊べます。つないでボタンを押すと、そちらに切り替わります）'}
          </strong>
        </span>
        <button
          className="btn btn-sm"
          style={{ marginLeft: 6 }}
          onClick={() => setShowControllerModal(true)}
        >
          ボタン設定 / 調整
        </button>
        <span className="panel-sub" style={{ marginLeft: 8 }}>
          約<Live store={diagnosticsStore} pick={(d) => d.estimatedHz}>{(hz) => hz}</Live>Hz / 判定補正{' '}
          {settings.judgeOffsetMs >= 0 ? `+${settings.judgeOffsetMs}` : settings.judgeOffsetMs}ms
          {frameReports.length > 0 && !isPlaying && <FrameReportNote reports={frameReports} />}
        </span>
      </div>
      {!connectedGamepad || keyboardMapping.always ? (
        <div className="shortcut-chips">
          <span><span className="kbd">{keyboardMapping.sides[settings.side].keys.map(codeName).join(' ')}</span>1〜7鍵</span>
          <span><span className="kbd">{keyboardMapping.sides[settings.side].scratch.map(codeName).join('・')}</span>皿</span>
          <span><span className="kbd">Space</span>再生/停止</span>
          <span><span className="kbd">Tab</span>設定</span>
          <span><span className="kbd">Enter 2回</span>SUD+切替</span>
          <span><span className="kbd">Enter+鍵盤</span>HS</span>
          <span><span className="kbd">Enter+上下</span>カバーの高さ</span>
        </div>
      ) : (
      <div className="shortcut-chips">
        <span>
          <span className="kbd">停止中 E1・E2</span>押している間 オプション
        </span>
        <span>
          <span className="kbd">プレイ中 E1連打</span>SUD+切替(FHS再同期)
        </span>
        <span>
          <span className="kbd">E1+皿</span>皿チョン / 高さ
        </span>
        <span>
          <span className="kbd">E1+黒/白鍵</span>HS ±
          {(settings.fhs ? settings.hsStep : 0.25).toFixed(2)}
        </span>
        <span>
          <span className="kbd">E1/E4+E2</span>FHS切替(緑数字固定)
        </span>
        <span>
          <span className="kbd">E3</span>再生　<span className="kbd">E1+E2</span>長押しで曲を終わらせる
        </span>
      </div>
      )}
    </footer>
  );
}
