import type { Dispatch, SetStateAction } from 'react';
import { useEffect, useRef, useState } from 'react';
import type { OptionBox, OptionPage } from '../components/OptionMenu';
import { PLACEMENT_OPTIONS } from '../components/placementOptions';
import { RANDOM_PLACEMENTS } from '../components/settings/choices';
import type { OptionPanel } from '../engine/gamepad';
import { GAUGE_SHIFTS, GAUGE_LABELS, SELECT_GAUGES } from '../engine/gaugeShift';
import { JUDGE_TIMING_LABELS } from '../engine/judge';
import { JUDGE_OFFSET_MAX, JUDGE_OFFSET_MIN } from '../engine/limits';
import { randomSeed } from '../engine/prng';
import type { GaugeShift, JudgeTiming, PlaySettings, ScoreTarget } from '../engine/types';
import { eachTurn } from '../menuInput';

/** 押し続けたときに、続けて変わり始めるまでと、その間隔。beatoraja の選曲画面と同じく、50回を超えたら10ずつ */
const REPEAT_AFTER_MS = 400;
const REPEAT_MS = 50;
const FAST_AFTER = 50;

const SHIFT_TEXT: Partial<Record<GaugeShift, [string, string]>> = {
  end: ['NONE', 'HARD・EX-HARD が0%になったら、その場で終わります'],
  continue: ['CONTINUE', '0%になっても、最後まで流します'],
  groove: ['HARD TO GROOVE', '0%になったら、NORMAL に移ります'],
  best: ['BEST CLEAR', 'クリアできる、いちばん上のゲージになります'],
  under: ['SELECT TO UNDER', '選んだゲージから下で、クリアできるいちばん上になります'],
};
const GAUGE_DESC = { normal: '終了時に80%以上でクリア', hard: '0%になると失敗', 'ex-hard': 'HARD より大きく減る' } as const;
export const TARGETS: readonly ScoreTarget[] = ['A', 'AA', 'AAA', 'MAX-', 'MAX'];

const onOff = (on: boolean) => ({ choices: [{ id: 'off', label: 'OFF' }, { id: 'on', label: 'ON' }], at: on ? 'on' : 'off' });
const round = <T,>(list: readonly T[], now: T, by: 1 | -1): T => list[(Math.max(0, list.indexOf(now)) + by + list.length) % list.length];

interface OptionMenuInput {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  setFhsMode: (on: boolean) => void;
  onGreen: (green: number) => void;
  switchSide: () => void;
  /** 大会と対戦で、決められている設定 */
  locked: { placement: boolean; gauge: boolean; shift: boolean };
}

/** START（E1）・SELECT（E2）を押している間の設定。並びと割り当ては beatoraja の選曲画面にならう（docs/specs/controls.md の OPT） */
export function useOptionMenu({ settings, setSettings, setFhsMode, onGreen, switchSide, locked }: OptionMenuInput) {
  const [panel, setPanel] = useState<OptionPanel>(0);
  const panelRef = useRef<OptionPanel>(0);
  const change = (patch: Partial<PlaySettings>) => setSettings((s) => ({ ...s, ...patch }));

  const green = (by: number): void => onGreen(Math.round(settings.greenNumber + by));
  const offset = (by: number): void => setSettings((s) => ({ ...s, judgeOffsetMs: Math.max(JUDGE_OFFSET_MIN, Math.min(JUDGE_OFFSET_MAX, s.judgeOffsetMs + by)) }));

  const pages: Record<Exclude<OptionPanel, 0>, OptionPage> = {
    1: {
      title: 'OPTION MENU',
      info: '白鍵盤と黒鍵盤でプレイオプションを、皿でターゲットを選べます。START を離すと閉じます。',
      wheel: {
        name: 'ターゲット', note: '目標にするスコア', choices: TARGETS.map((id) => ({ id, label: id === 'MAX' || id === 'MAX-' ? id : `RANK ${id}` })), at: settings.scoreTarget,
        change: (by) => setSettings((s) => ({ ...s, scoreTarget: round(TARGETS, s.scoreTarget, by) })),
      },
      boxes: [
        {
          name: '譜面オプション', keys: [{ lane: 1, mark: '▼' }, { lane: 2, mark: '▲' }], choices: PLACEMENT_OPTIONS, at: settings.placement, disabled: locked.placement,
          change: (by) => setSettings((s) => {
            const placement = round(PLACEMENT_OPTIONS.map((p) => p.id), s.placement, by);
            return { ...s, placement, placementSeed: RANDOM_PLACEMENTS.includes(placement) ? randomSeed() : s.placementSeed };
          }),
        },
        {
          name: 'ゲージオプション', keys: [{ lane: 3, mark: '▼' }], disabled: locked.gauge,
          choices: SELECT_GAUGES.map((id) => ({ id, label: GAUGE_LABELS[id], desc: GAUGE_DESC[id] })), at: settings.gaugeType,
          change: (by) => setSettings((s) => ({ ...s, gaugeType: round(SELECT_GAUGES, s.gaugeType, by) })),
        },
        {
          name: 'SUDDEN+', keys: [{ lane: 4, mark: '●' }], ...onOff(settings.suddenEnabled), note: 'レーンの上を隠すカバー。位置は、プレイ中に START を押しながら皿で変えます',
          change: () => setSettings((s) => ({ ...s, suddenEnabled: !s.suddenEnabled })),
        },
        {
          name: 'ハイスピード固定', keys: [{ lane: 5, mark: '●' }], choices: [{ id: 'off', label: 'OFF' }, { id: 'on', label: '緑数字を固定' }], at: settings.fhs ? 'on' : 'off', note: 'BPM が変わっても、ノーツの見える時間をそろえます',
          change: () => setFhsMode(!settings.fhs),
        },
        {
          name: 'プレイサイド', keys: [{ lane: 6, mark: '●' }, { lane: 7, mark: '●' }], choices: [{ id: '1P', label: '1P' }, { id: '2P', label: '2P' }], at: settings.side, note: '皿の左右',
          change: switchSide,
        },
      ],
    },
    2: {
      title: 'ASSIST OPTION MENU',
      info: '練習のための設定です。記録の扱いが変わるものは、項目の下に書いてあります。',
      boxes: [
        {
          name: '判定幅', record: 'split', keys: [{ lane: 1, mark: '▼' }], choices: (['easy', 'normal', 'hard'] as const).map((id) => ({ id, label: JUDGE_TIMING_LABELS[id] })), at: settings.judgeTiming, disabled: locked.shift,
          change: (by) => setSettings((s) => ({ ...s, judgeTiming: round<JudgeTiming>(['easy', 'normal', 'hard'], s.judgeTiming, by) })),
        },
        { name: '判定', record: settings.judgeEnabled ? 'none' : 'lost', keys: [{ lane: 2, mark: '●' }], ...onOff(settings.judgeEnabled), note: '切ると、譜面を流すだけになります', disabled: locked.gauge, change: () => change({ judgeEnabled: !settings.judgeEnabled }) },
        {
          name: '再生速度', record: 'split', keys: [{ lane: 3, mark: '－' }, { lane: 5, mark: '＋' }], value: `${settings.playbackRate.toFixed(2)}倍`, note: '0.05 ずつ', disabled: locked.placement,
          change: (by) => setSettings((s) => ({ ...s, playbackRate: Math.max(0.5, Math.min(2, Math.round((s.playbackRate + by * 0.05) * 100) / 100)) })),
        },
        { name: 'スコアグラフ', record: 'none', keys: [{ lane: 4, mark: '●' }], ...onOff(settings.scoreGraphEnabled), change: () => change({ scoreGraphEnabled: !settings.scoreGraphEnabled }) },
        { name: '自己ベストのレーン', record: 'none', keys: [{ lane: 6, mark: '●' }], ...onOff(settings.bestLaneEnabled), change: () => change({ bestLaneEnabled: !settings.bestLaneEnabled }) },
        { name: '集中モード', record: 'none', keys: [{ lane: 7, mark: '●' }], ...onOff(settings.theaterMode), note: 'プレイ画面の情報を減らします', change: () => change({ theaterMode: !settings.theaterMode }) },
      ],
    },
    3: {
      title: 'SUB OPTION MENU',
      info: '押し続けると、数字が続けて変わります。',
      boxes: [
        { name: '曲とキー音', keys: [{ lane: 1, mark: '●' }], ...onOff(settings.bmsSoundEnabled), note: '切ると、手拍子と皿の音で流れます', change: () => change({ bmsSoundEnabled: !settings.bmsSoundEnabled }) },
        {
          name: 'ゲージオートシフト（GAS）', keys: [{ lane: 2, mark: '▼' }], disabled: locked.shift,
          choices: GAUGE_SHIFTS.map((id) => ({ id, label: SHIFT_TEXT[id]![0], desc: SHIFT_TEXT[id]![1] })), at: settings.gaugeShift,
          change: (by) => setSettings((s) => ({ ...s, gaugeShift: round(GAUGE_SHIFTS, s.gaugeShift, by) })),
        },
        { name: 'FAST・SLOW の表示', keys: [{ lane: 3, mark: '●' }], ...onOff(settings.showFastSlow), change: () => change({ showFastSlow: !settings.showFastSlow }) },
        { name: 'ノーツ表示時間（緑数字）', keys: [{ lane: 4, mark: '－' }, { lane: 6, mark: '＋' }], value: String(settings.greenNumber), change: green },
        { name: '判定タイミング調整', keys: [{ lane: 5, mark: '－' }, { lane: 7, mark: '＋' }], value: `${settings.judgeOffsetMs}ms`, note: 'FAST が多いときは －、SLOW が多いときは ＋ へ', change: offset },
      ],
    },
  };

  /** 2つ目の鍵は、逆へ動かす（▲・＋）。▼ は次、－ は減らす */
  const boxOf = (lane: number): { box: OptionBox; by: 1 | -1 } | null => {
    if (panelRef.current === 0) return null;
    const box = pagesRef.current[panelRef.current].boxes.find((b) => b.keys.some((k) => k.lane === lane));
    const mark = box?.keys.find((k) => k.lane === lane)!.mark;
    return box && !box.disabled ? { box, by: mark === '▲' || mark === '－' ? -1 : 1 } : null;
  };
  const pagesRef = useRef(pages);
  pagesRef.current = pages;
  const timer = useRef(0);
  const stop = () => window.clearTimeout(timer.current);
  useEffect(() => stop, []);

  const press = (lane: number, pressed: boolean): void => {
    stop();
    const found = pressed ? boxOf(lane) : null;
    if (!found) return;
    found.box.change(found.by);
    // 数字だけのものは、押し続けると続けて変わる
    if (found.box.choices) return;
    let count = 1;
    const again = (): void => {
      const now = boxOf(lane);
      if (!now) return;
      count += 1;
      const times = count > FAST_AFTER && now.box.name !== '再生速度' ? 10 : 1;
      now.box.change((now.by * times) as 1);
      timer.current = window.setTimeout(again, REPEAT_MS);
    };
    timer.current = window.setTimeout(again, REPEAT_AFTER_MS);
  };
  const hold = (next: OptionPanel): void => {
    if (next === panelRef.current) return;
    stop();
    panelRef.current = next;
    setPanel(next);
  };
  const turn = (amount: number): void => {
    const wheel = panelRef.current === 0 ? undefined : pagesRef.current[panelRef.current].wheel;
    if (wheel) eachTurn(amount, wheel.change);
  };
  return { panel, page: panel === 0 ? null : pages[panel], hold, press, turn, panelRef };
}
