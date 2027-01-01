import type { JudgeLiveSnapshot, PlaySettings } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import type { PlayFit } from '../../frameFit';
import type { PlacementChoice } from '../placementOptions';

interface PlayHudProps {
  show: PlayFit['show'];
  bpmStore: LiveStore<number>;
  liveRate: number;
  settings: PlaySettings;
  activePlacementInfo: PlacementChoice | undefined;
  greenStore: LiveStore<number>;
  speedGreens: { slow: number; fast: number; } | null;
  effectiveWhite: number;
  liveHiSpeed: number;
  judgeStore: LiveStore<JudgeLiveSnapshot>;
  /** 集中モード */
  quiet: boolean;
}

/** レーンの横に出す、速さと判定の内訳 */
export function PlayHud({
  show,
  bpmStore,
  liveRate,
  settings,
  activePlacementInfo,
  greenStore,
  speedGreens,
  effectiveWhite,
  liveHiSpeed,
  judgeStore,
  quiet,
}: PlayHudProps) {
  return (
    <div className="hud-column">
      <div className="hud-box">
        <div className="hud-label">BPM</div>
        <div className="hud-value bpm"><Live store={bpmStore}>{(bpm) => bpm}</Live></div>
        <div className="rate-badge">
          {liveRate !== 1 && `${liveRate.toFixed(2)}倍 `}
          {settings.placement !== 'regular' && activePlacementInfo?.label}
        </div>
      </div>
      {settings.numbersAlways && (
      <div className="hud-box">
        <div className="hud-label">
          GREEN {settings.fhs ? `(固定:${settings.greenNumber})` : '(調整中)'}
        </div>
        <div className="hud-value green"><Live store={greenStore}>{(green) => green}</Live></div>
        {speedGreens && <div className="green-range" title="今のハイスピードのまま、いちばん遅い所と、いちばん速い所での緑数字">{speedGreens.slow}-{speedGreens.fast}</div>}
      </div>
      )}
      <div className="hud-box">
        <div className="hud-label">{settings.numbersAlways ? 'WHITE / HS' : 'HI-SPEED'}</div>
        <div className="hud-value white">
          {settings.numbersAlways ? (
            <>
              {effectiveWhite}{' '}
              <span className="hs">({liveHiSpeed.toFixed(2)})</span>
            </>
          ) : (
            <span className="hs">{liveHiSpeed.toFixed(2)}</span>
          )}
        </div>
      </div>

      {settings.judgeEnabled && show.counts && !quiet && (
        <Live store={judgeStore}>{(liveJudge) => (
          <div className="hud-box judge-mini-grid">
            <span style={{ color: '#e3eceb' }}>PG:{liveJudge.counts.PGREAT}</span>
            <span style={{ color: '#e0bd5a' }}>GR:{liveJudge.counts.GREAT}</span>
            <span style={{ color: '#d8a04c' }}>GD:{liveJudge.counts.GOOD}</span>
            <span style={{ color: '#c46a4a' }}>
              BP:{liveJudge.counts.BAD + liveJudge.counts.POOR}
            </span>
            <span className="fs-fast">F:{liveJudge.fastCount}</span>
            <span className="fs-slow">S:{liveJudge.slowCount}</span>
          </div>
        )}</Live>
      )}
    </div>
  );
}
