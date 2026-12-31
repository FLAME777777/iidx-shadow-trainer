import type { Dispatch, SetStateAction } from 'react';
import { JUDGE_TIMINGS, JUDGE_TIMING_LABELS } from '../../engine/judge';
import type { BombLevel, GaugeShift, JudgeStyle, PlaySettings, ScoreTarget, ScratchVisualMode, SelectGauge } from '../../engine/types';
import { Live } from '../../liveStore';
import type { LiveStore } from '../../liveStore';
import type { DailyPractice } from '../../useDailyPractice';
import { InlineNumberInput } from '../InlineNumberInput';
import { MATCH_SHIFT_LABELS } from '../ruleLabels';

interface JudgePanelProps {
  /** 対戦中は、準備完了のときに決めたゲージから変えられない */
  gaugeLocked: boolean;
  /** 大会とアリーナでは、選べるものが違う */
  inMatch: boolean;
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  dailyStore: LiveStore<DailyPractice>;
  continuousStore: LiveStore<number>;
  setContinuousPlaySec: (next: number | ((prev: number) => number)) => void;
}

/** かっこの中は、beatoraja の Gauge Auto Shift での名前 */
const GAUGE_SHIFT_CHOICES: { id: GaugeShift; label: string; note: string }[] = [
  { id: 'end', label: 'その場で終了', note: 'STAGE FAILED になる（NONE）' },
  { id: 'under', label: '下のゲージへ', note: '選んだゲージから ASSIST EASY までのうち、クリアできるいちばん上のゲージになる（SELECT TO UNDER）' },
  { id: 'groove', label: 'NORMAL へ', note: 'EX-HARD からも、すぐ NORMAL になる（SURVIVAL TO GROOVE）' },
  { id: 'best', label: 'いちばん上のゲージ', note: '選んだゲージに関係なく、ASSIST EASY までのうち、クリアできるいちばん上のゲージになる（BEST CLEAR）' },
  { id: 'continue', label: '最後まで流す', note: '0のまま続け、最後に FAILED になる（CONTINUE）' },
];

/** 大会とアリーナで選べるもの（AID-010） */
const MATCH_CHOICES: typeof GAUGE_SHIFT_CHOICES = [
  { id: 'freeze', label: MATCH_SHIFT_LABELS.freeze, note: '曲は最後まで流れ、点数は増えない' },
  { id: 'under', label: MATCH_SHIFT_LABELS.under, note: '選んだゲージから ASSIST EASY までのうち、クリアできるいちばん上のゲージになる' },
];

/** 判定・ゲージ・判定文字の設定 */
export function JudgePanel({
  gaugeLocked,
  inMatch,
  settings,
  setSettings,
  dailyStore,
  continuousStore,
  setContinuousPlaySec,
}: JudgePanelProps) {
  const shifts = inMatch ? MATCH_CHOICES : GAUGE_SHIFT_CHOICES;
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">打鍵判定・仮想ゲージ・判定文字スキン</h2>
        <label className="toggle-chip">
          <input
            type="checkbox"
            checked={settings.judgeEnabled}
            onChange={(e) =>
              setSettings((s) => ({ ...s, judgeEnabled: e.target.checked }))
            }
          />
          打鍵判定 ON
        </label>
      </div>

      <div className="inline-row" style={{ marginBottom: 10 }}>
        <span className="panel-sub">仮想ゲージ:</span>
        {(
          [
            { id: 'normal', label: 'NORMAL (80%)' },
            { id: 'hard', label: 'HARD' },
            { id: 'ex-hard', label: 'EX-HARD' },
          ] as { id: SelectGauge; label: string }[]
        ).map((g) => (
          <button
            key={g.id}
            className={`pill ${settings.gaugeType === g.id ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            disabled={!settings.judgeEnabled || gaugeLocked}
            onClick={() => setSettings((s) => ({ ...s, gaugeType: g.id }))}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="inline-row" style={{ marginBottom: 10 }}>
        <span className="panel-sub">ゲージが0になったら:</span>
        {shifts.map((g) => (
          <button
            key={g.id}
            className={`pill ${settings.gaugeShift === g.id ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            disabled={!settings.judgeEnabled || gaugeLocked}
            aria-pressed={settings.gaugeShift === g.id}
            onClick={() => setSettings((s) => ({ ...s, gaugeShift: g.id }))}
          >
            {g.label}
          </button>
        ))}
        <span className="panel-sub">{shifts.find((g) => g.id === settings.gaugeShift)?.note}。次に始めるときから</span>
      </div>

      <div className="inline-row" style={{ marginBottom: 10 }}>
        <span className="panel-sub">判定幅:</span>
        {(['easy', 'normal', 'hard'] as const).map((t) => (
          <button
            key={t}
            className={`pill ${settings.judgeTiming === t ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            disabled={!settings.judgeEnabled}
            onClick={() => setSettings((s) => ({ ...s, judgeTiming: t }))}
          >
            {JUDGE_TIMING_LABELS[t]}
          </button>
        ))}
        <span className="panel-sub">
          PGREAT ±{Math.round(JUDGE_TIMINGS[settings.judgeTiming].tap.PGREAT)}ms・GREAT ±
          {Math.round(JUDGE_TIMINGS[settings.judgeTiming].tap.GREAT)}ms・GOOD ±
          {JUDGE_TIMINGS[settings.judgeTiming].tap.GOOD}ms。途中で変えると、次に始めるプレイから効きます
        </span>
      </div>

      <div className="inline-row" style={{ marginBottom: 10 }}>
        <span className="panel-sub">判定文字スタイル:</span>
        {(
          [
            { id: 'fixed-color', label: '固定色（チカチカ防止）' },
            { id: 'arcade-flash', label: '標準点滅' },
            { id: 'monochrome', label: '単色モノクロ' },
            { id: 'custom-image', label: '自作画像スキン' },
          ] as { id: JudgeStyle; label: string }[]
        ).map((st) => (
          <button
            key={st.id}
            className={`pill ${settings.judgeStyle === st.id ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            disabled={!settings.judgeEnabled}
            onClick={() => setSettings((s) => ({ ...s, judgeStyle: st.id }))}
          >
            {st.label}
          </button>
        ))}
      </div>

      <div className="inline-row" style={{ marginBottom: 10 }}>
        <span className="panel-sub">ボム（叩いた所の光）:</span>
        {(
          [
            { id: 'off', label: 'なし' },
            { id: 'weak', label: '弱め' },
            { id: 'strong', label: '標準' },
          ] as { id: BombLevel; label: string }[]
        ).map((b) => (
          <button
            key={b.id}
            className={`pill ${settings.bombLevel === b.id ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            disabled={!settings.judgeEnabled}
            onClick={() => setSettings((s) => ({ ...s, bombLevel: b.id }))}
          >
            {b.label}
          </button>
        ))}
      </div>

      <div className="controls-grid">
        <div className="field">
          <div className="field-head">
            <span>判定文字の高さ位置</span>
            <InlineNumberInput
              value={settings.judgePositionPct}
              min={10}
              max={85}
              step={1}
              unit="%"
              disabled={!settings.judgeEnabled}
              onChange={(v) => setSettings((s) => ({ ...s, judgePositionPct: v }))}
            />
          </div>
          <input
            type="range"
            min={10}
            max={85}
            step={1}
            disabled={!settings.judgeEnabled}
            value={settings.judgePositionPct}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                judgePositionPct: Number(e.target.value),
              }))
            }
          />
        </div>
        <div className="field" style={{ justifyContent: 'center' }}>
          <div className="inline-row">
            <label className="toggle-chip">
              <input
                type="checkbox"
                disabled={!settings.judgeEnabled}
                checked={settings.showFastSlow}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, showFastSlow: e.target.checked }))
                }
              />
              FAST / SLOW 表示
            </label>
            <label className="toggle-chip">
              <input
                type="checkbox"
                disabled={!settings.judgeEnabled || !settings.showFastSlow}
                checked={settings.showEarlyLateMs}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, showEarlyLateMs: e.target.checked }))
                }
              />
              誤差(ms)併記
            </label>
            <label className="toggle-chip">
              <input
                type="checkbox"
                disabled={!settings.judgeEnabled}
                checked={settings.scoreGraphEnabled}
                onChange={(e) => setSettings((s) => ({ ...s, scoreGraphEnabled: e.target.checked }))}
              />
              スコアグラフ
            </label>
            <label className="toggle-chip">
              <input
                type="checkbox"
                checked={settings.bestLaneEnabled}
                onChange={(e) => setSettings((s) => ({ ...s, bestLaneEnabled: e.target.checked }))}
              />
              自己ベストのレーンを並べる
            </label>
            <label className="toggle-chip">
              目標
              <select
                className="select-input"
                disabled={!settings.judgeEnabled || !settings.scoreGraphEnabled}
                value={settings.scoreTarget}
                onChange={(e) => setSettings((s) => ({ ...s, scoreTarget: e.target.value as ScoreTarget }))}
              >
                {(['AAA', 'AA', 'A'] as const).map((t) => <option key={t}>{t}</option>)}
              </select>
            </label>
          </div>
        </div>
      </div>

      <div className="sub-options">
        <span className="panel-sub">皿レーン表示（視覚補助）:</span>
        {(
          [
            { id: 'normal', label: '通常' },
            { id: 'dim', label: '皿減光（鍵盤集中）' },
            { id: 'scratch-only', label: '皿のみ強調' },
          ] as { id: ScratchVisualMode; label: string }[]
        ).map((sv) => (
          <button
            key={sv.id}
            className={`pill ${settings.scratchVisualMode === sv.id ? 'active' : ''}`}
            style={{ padding: '3px 9px', fontSize: 12 }}
            onClick={() => setSettings((s) => ({ ...s, scratchVisualMode: sv.id }))}
          >
            {sv.label}
          </button>
        ))}
      </div>

      <div className="sub-options">
        <span className="panel-sub">休憩リマインド目安（0分でOFF）:</span>
        <InlineNumberInput
          value={settings.breakReminderMinutes}
          min={0}
          max={120}
          step={5}
          width={56}
          unit="分"
          onChange={(v) => setSettings((s) => ({ ...s, breakReminderMinutes: v }))}
        />
        <span className="panel-sub">
          <Live store={dailyStore}>
            {(d) => `／ 本日 ${Math.floor(d.playSec / 60)}分・${d.presses.toLocaleString()}打`}
          </Live>
        </span>
        <Live store={continuousStore} pick={(sec) => sec > 0}>{(running) => running && (
          <button
            className="btn btn-sm"
            onClick={() => setContinuousPlaySec(0)}
          >
            連続タイマーリセット
          </button>
        )}</Live>
      </div>
    </div>
  );
}
