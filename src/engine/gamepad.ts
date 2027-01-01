import { storageKey } from './identity';
import type { CaptureTarget, ControllerMapping, InputEdgeKind } from './types';
import { storage } from '../platform/storage';
import { input } from '../platform/input';
import { Turntable } from './turntable';
import type { PadState } from '../platform/input';

const STORAGE_KEY = storageKey('controller-mapping-v1');

export const DEFAULT_CONTROLLER_MAPPING: ControllerMapping = {
  keys: [0, 1, 2, 3, 4, 5, 6],
  e1: 8,
  e2: 9,
  e3: 10,
  e4: 11,
  scratchAxis: 0,
  scratchSensitivity: 180,
  scratchInvert: false,
};

export function loadControllerMapping(): ControllerMapping {
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONTROLLER_MAPPING, keys: [...DEFAULT_CONTROLLER_MAPPING.keys] };
    const parsed = JSON.parse(raw) as Partial<ControllerMapping>;
    if (
      !Array.isArray(parsed.keys) ||
      parsed.keys.length !== 7 ||
      !parsed.keys.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= -1 && n < 64)
    ) {
      return { ...DEFAULT_CONTROLLER_MAPPING, keys: [...DEFAULT_CONTROLLER_MAPPING.keys] };
    }
    const validBtn = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < 64 ? v : fallback;
    const validAxis = (v: unknown, fallback: number) =>
      typeof v === 'number' && Number.isInteger(v) && v >= -1 && v < 16 ? v : fallback;

    return {
      keys: parsed.keys as [number, number, number, number, number, number, number],
      e1: validBtn(parsed.e1, DEFAULT_CONTROLLER_MAPPING.e1),
      e2: validBtn(parsed.e2, DEFAULT_CONTROLLER_MAPPING.e2),
      e3: validBtn(parsed.e3, DEFAULT_CONTROLLER_MAPPING.e3),
      e4: validBtn(parsed.e4, DEFAULT_CONTROLLER_MAPPING.e4),
      scratchAxis: validAxis(parsed.scratchAxis, DEFAULT_CONTROLLER_MAPPING.scratchAxis),
      scratchSensitivity:
        typeof parsed.scratchSensitivity === 'number'
          ? Math.max(40, Math.min(500, parsed.scratchSensitivity))
          : DEFAULT_CONTROLLER_MAPPING.scratchSensitivity,
      scratchInvert: Boolean(parsed.scratchInvert),
    };
  } catch {
    return { ...DEFAULT_CONTROLLER_MAPPING, keys: [...DEFAULT_CONTROLLER_MAPPING.keys] };
  }
}

export function saveControllerMapping(mapping: ControllerMapping): void {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(mapping));
  } catch {
    // プライベートモード等で保存不可の場合は無視
  }
}

/** 出しているオプションの画面。0 はなし、1 は START（E1）、2 は SELECT（E2）、3 は両方を押している間 */
export type OptionPanel = 0 | 1 | 2 | 3;

/** 止まっている画面での操作（docs/specs/controls.md の NAV・OPT） */
export interface MenuActions {
  /** 毎回呼ぶ。今押しているボタンで決まる、オプションの画面 */
  hold: (panel: OptionPanel) => void;
  /** オプションの画面を出している間の鍵盤 */
  option: (lane: number, pressed: boolean) => void;
  /** オプションの画面を出している間の皿。感度を掛けた回転量 */
  turnOption: (amount: number) => void;
}

export interface ControllerActions {
  /** 止まっている画面なら、その操作。プレイ中と、始まる前の空白では null（START はハイスピードとカバーに使う） */
  menu?: () => MenuActions | null;
  /** 始まる前の空白か。プレイ中と同じく、E1＋E2 の長押しでやめられる */
  isWaiting?: () => boolean;
  isPlaying: () => boolean;
  onTogglePlay: () => void;
  /** 最後のノーツが終わっているか */
  isOver?: () => boolean;
  /** 曲を終わらせる。続きからは始められない。chord は、押し始めに FHS を切り替えた E1＋E2 で終わらせたか */
  onStopSong: (chord: boolean) => void;
  onToggleSudden: () => void;
  onToggleFhs: () => void;
  onAdjustCoverByScratch: (deltaSteps: number) => void;
  onScratchScroll?: (scaledDelta: number) => void;
  onAdjustHiSpeed: (direction: 1 | -1) => void;
  onRerollChart: () => void;
  onConnectionChange: (name: string | null) => void;
  onCaptureComplete: (target: Exclude<CaptureTarget, null>, index: number) => void;
  onLaneInput?: (
    lane: number,
    kind: InputEdgeKind,
    perfTimeMs: number,
    frameDeltaMs: number,
    deviceTimeMs: number
  ) => void;
}

export interface GamepadDebugSnapshot {
  name: string | null;
  pressedButtons: number[];
  axes: number[];
}

/** E1＋E2 を押し続けて、曲を終わらせるまで。beatoraja の既定と同じ */
export const STOP_HOLD_MS = 1000;

export class ControllerManager {
  private mapping: ControllerMapping;
  private connectedName: string | null = null;
  private captureTarget: CaptureTarget = null;
  private captureBaselineAxes: number[] = [];
  private captureBaselineButtons: boolean[] = [];

  private prevButtons = new Map<number, boolean>();
  private readonly turntable = new Turntable();
  private scratchAccum = 0;
  private prevPollPerfMs: number | null = null;

  private lastModifierTapMs = 0;
  private modifierComboUsed = false;
  private e4IdleComboUsed = false;
  private prevFhsChord = false;
  /** 再生中に、E1＋E2 を押し始めた時刻。終わらせたら、離すまで無限大 */
  private stopSinceMs: number | null = null;

  private keyboardLanes = new Array<boolean>(8).fill(false);

  public activeLanes = new Array<boolean>(8).fill(false);

  constructor(initialMapping: ControllerMapping) {
    this.mapping = initialMapping;
  }

  public isConnected(): boolean {
    return this.connectedName !== null;
  }

  /** 今そのボタンを押しているか */
  public isHeld(button: 'e1' | 'e2' | 'e3' | 'e4'): boolean {
    const gp = this.findPreferredGamepad();
    return gp !== null && this.isPressed(gp, this.mapping[button]);
  }

  public setMapping(mapping: ControllerMapping): void {
    this.mapping = mapping;
    this.turntable.clear();
    this.scratchAccum = 0;
  }

  public setKeyboardLane(lane: number, pressed: boolean): void {
    if (lane >= 0 && lane <= 7) {
      this.keyboardLanes[lane] = pressed;
    }
  }

  public startCapture(target: CaptureTarget): void {
    this.captureTarget = target;
    const gp = this.findPreferredGamepad();
    this.captureBaselineAxes = gp ? Array.from(gp.axes) : [];
    this.captureBaselineButtons = gp ? gp.buttons.map((b) => b.pressed) : [];
  }

  public getDebugSnapshot(): GamepadDebugSnapshot {
    const gp = this.findPreferredGamepad();
    if (!gp) return { name: null, pressedButtons: [], axes: [] };
    const pressedButtons: number[] = [];
    gp.buttons.forEach((b, idx) => {
      if (b.pressed) pressedButtons.push(idx);
    });
    return {
      name: gp.id,
      pressedButtons,
      axes: Array.from(gp.axes).map((a) => Number((a || 0).toFixed(2))),
    };
  }

  private findPreferredGamepad(): PadState | null {
    const pads = input.pads();
    let fallback: PadState | null = null;
    for (const pad of pads) {
      if (!pad) continue;
      if (!fallback) fallback = pad;
      const idUpper = pad.id.toUpperCase();
      if (
        idUpper.includes('PHOENIXWAN') ||
        idUpper.includes('DAO') ||
        idUpper.includes('INFINITAS') ||
        idUpper.includes('GAMO2') ||
        idUpper.includes('IIDX')
      ) {
        return pad;
      }
    }
    return fallback;
  }

  private isPressed(gp: PadState, btnIndex: number): boolean {
    if (btnIndex < 0 || btnIndex >= gp.buttons.length) return false;
    return Boolean(gp.buttons[btnIndex]?.pressed);
  }

  /** atMs は、変化した時刻が分かっているときの、その時刻。なければ、今の時刻から1コマ前までのどこか */
  public poll(nowMs: number, actions: ControllerActions, atMs: number | null = null): void {
    const pollPerfMs = atMs ?? performance.now();
    const frameDeltaMs =
      atMs !== null ? 0 : this.prevPollPerfMs !== null ? Math.max(0.5, pollPerfMs - this.prevPollPerfMs) : 16.67;
    this.prevPollPerfMs = pollPerfMs;

    const gp = this.findPreferredGamepad();
    const nextName = gp ? gp.id : null;
    if (nextName !== this.connectedName) {
      if (this.connectedName !== null) {
        this.releaseHeld(actions, pollPerfMs);
        // START を押したまま抜けても、オプションの画面を残さない
        actions.menu?.()?.hold(0);
        this.prevFhsChord = false;
        this.stopSinceMs = null;
      }
      this.connectedName = nextName;
      this.turntable.clear();
      this.scratchAccum = 0;
      this.prevButtons.clear();
      actions.onConnectionChange(nextName);
    }

    for (let i = 0; i < 8; i++) {
      this.activeLanes[i] = this.keyboardLanes[i];
    }

    if (!gp) return;

    if (this.captureTarget !== null) {
      this.handleCapture(gp, actions);
      return;
    }

    const rising = (btnIndex: number): boolean => {
      if (btnIndex < 0) return false;
      const cur = this.isPressed(gp, btnIndex);
      const prev = this.prevButtons.get(btnIndex) ?? false;
      return cur && !prev;
    };

    const falling = (btnIndex: number): boolean => {
      if (btnIndex < 0) return false;
      const cur = this.isPressed(gp, btnIndex);
      const prev = this.prevButtons.get(btnIndex) ?? false;
      return !cur && prev;
    };

    for (let k = 0; k < 7; k++) {
      if (this.isPressed(gp, this.mapping.keys[k])) {
        this.activeLanes[k + 1] = true;
      }
    }

    const scratchRested = this.turntable.rest(pollPerfMs);
    const turned =
      this.mapping.scratchAxis >= 0 && this.mapping.scratchAxis < gp.axes.length
        ? this.turntable.turn(gp.axes[this.mapping.scratchAxis], pollPerfMs)
        : { delta: 0, pressed: false };
    const scratchDelta = this.mapping.scratchInvert ? -turned.delta : turned.delta;
    if (this.turntable.isTurning) this.activeLanes[0] = true;

    const playing = actions.isPlaying();
    const e1Down = this.isPressed(gp, this.mapping.e1);
    const e2Down = this.isPressed(gp, this.mapping.e2);
    const e4Down = this.isPressed(gp, this.mapping.e4);

    /** 最後のノーツの後は、E1 か E2 を押せば、すぐリザルトへ進む（beatoraja と同じ） */
    const skip = playing && (e1Down || e2Down) && actions.isOver?.() === true;
    if (skip) actions.onStopSong(this.prevFhsChord && e1Down && e2Down);

    const modifierDown = e1Down || (playing && e4Down);
    const menu = actions.menu?.() ?? null;
    const modifierRising = (!menu && rising(this.mapping.e1)) || (playing && rising(this.mapping.e4));

    /** 止まっている画面では、START と SELECT を押している間だけ、オプションの画面を出す */
    const panel: OptionPanel = menu ? (e1Down && e2Down ? 3 : e1Down ? 1 : e2Down ? 2 : 0) : 0;
    menu?.hold(panel);
    if (menu) {
      for (let k = 0; k < 7; k++) {
        const btn = this.mapping.keys[k];
        // 離したことは、画面を閉じた後でも伝える。押し続けて変えるものを止めるため
        if (falling(btn)) menu.option(k + 1, false);
        else if (panel !== 0 && rising(btn)) menu.option(k + 1, true);
      }
      if (panel !== 0 && scratchDelta !== 0) menu.turnOption(scratchDelta * this.mapping.scratchSensitivity);
    }

    // Phase 2 入力計測フック（修飾ボタン押下中の設定操作は打鍵イベントに含めない）
    if (!modifierDown && !e2Down) {
      for (let k = 0; k < 7; k++) {
        const btn = this.mapping.keys[k];
        if (rising(btn)) {
          actions.onLaneInput?.(k + 1, 'press', pollPerfMs, frameDeltaMs, gp.timestamp);
        } else if (falling(btn)) {
          actions.onLaneInput?.(k + 1, 'release', pollPerfMs, frameDeltaMs, gp.timestamp);
        }
      }

      if (playing) {
        // 止まったと分かるのは後なので、最後に動いた時刻で伝える（BSS の終点がずれないように）
        if (scratchRested) actions.onLaneInput?.(0, 'release', this.turntable.movedMs, frameDeltaMs, gp.timestamp);
        if (turned.pressed) actions.onLaneInput?.(0, 'press', pollPerfMs, frameDeltaMs, gp.timestamp);
      }
    }

    const fhsChord = !menu && ((e1Down && e2Down) || (e4Down && e2Down));
    if (fhsChord && !this.prevFhsChord && !skip) {
      actions.onToggleFhs();
      this.modifierComboUsed = true;
      this.e4IdleComboUsed = true;
    }
    this.prevFhsChord = fhsChord;

    if (modifierRising && !fhsChord && !skip) {
      if (nowMs - this.lastModifierTapMs <= 320 && !this.modifierComboUsed) {
        actions.onToggleSudden();
        this.lastModifierTapMs = 0;
        this.modifierComboUsed = true;
      } else {
        this.lastModifierTapMs = nowMs;
        this.modifierComboUsed = false;
      }
    }

    // 皿が止まっている間も、1目盛りに満たない分を残す。細かく読むほど、動く量が減らないように
    if (modifierDown && !e2Down && !menu) {
      this.scratchAccum += scratchDelta * this.mapping.scratchSensitivity;
      const steps = Math.trunc(this.scratchAccum);
      if (steps !== 0) {
        this.scratchAccum -= steps;
        this.modifierComboUsed = true;
        actions.onAdjustCoverByScratch(steps);
      }
    } else {
      this.scratchAccum = 0;
      if (!playing && !modifierDown && !e2Down && !e4Down && scratchDelta !== 0) {
        actions.onScratchScroll?.(scratchDelta * this.mapping.scratchSensitivity);
      }
    }

    if (modifierDown && !e2Down && !menu) {
      for (let k = 0; k < 7; k++) {
        if (rising(this.mapping.keys[k])) {
          const laneNum = k + 1;
          const isBlackKey = laneNum % 2 === 0;
          this.modifierComboUsed = true;
          actions.onAdjustHiSpeed(isBlackKey ? 1 : -1);
        }
      }
    }

    // 始めるのと、始まる前の空白を取りやめるのは E3。曲を終わらせるのは E1＋E2 の長押し（beatoraja と同じ）
    if (!(playing || actions.isWaiting?.()) || skip || !e1Down || !e2Down) this.stopSinceMs = null;
    else {
      this.stopSinceMs ??= nowMs;
      if (nowMs - this.stopSinceMs > STOP_HOLD_MS) {
        this.stopSinceMs = Infinity;
        actions.onStopSong(true);
      }
    }
    if (!playing && rising(this.mapping.e3)) actions.onTogglePlay();

    if (!playing) {
      if (rising(this.mapping.e4) && !e2Down) {
        this.e4IdleComboUsed = false;
      }
      if (falling(this.mapping.e4) && !this.e4IdleComboUsed) {
        actions.onRerollChart();
      }
    }

    const tracked = [
      ...this.mapping.keys,
      this.mapping.e1,
      this.mapping.e2,
      this.mapping.e3,
      this.mapping.e4,
    ];
    for (const idx of tracked) {
      if (idx >= 0) {
        this.prevButtons.set(idx, this.isPressed(gp, idx));
      }
    }
  }

  /** 押したまま抜けた鍵を、離したことにする */
  private releaseHeld(actions: ControllerActions, perfMs: number): void {
    this.mapping.keys.forEach((btn, k) => {
      if (this.prevButtons.get(btn)) actions.onLaneInput?.(k + 1, 'release', perfMs, 0, perfMs);
    });
    if (this.turntable.isTurning && actions.isPlaying()) actions.onLaneInput?.(0, 'release', this.turntable.movedMs, 0, perfMs);
  }

  private handleCapture(gp: PadState, actions: ControllerActions): void {
    const target = this.captureTarget;
    if (!target) return;

    if (target === 'scratchAxis') {
      for (let i = 0; i < gp.axes.length; i++) {
        // まだ一度も知らせのない軸は NaN。最初の値を、動く前の位置とみなす
        if (Number.isNaN(this.captureBaselineAxes[i])) this.captureBaselineAxes[i] = gp.axes[i];
        const base = this.captureBaselineAxes[i] ?? 0;
        let diff = gp.axes[i] - base;
        if (diff > 1.0) diff -= 2.0;
        if (diff < -1.0) diff += 2.0;
        if (Math.abs(diff) > 0.18) {
          this.captureTarget = null;
          actions.onCaptureComplete('scratchAxis', i);
          return;
        }
      }
      return;
    }

    for (let i = 0; i < gp.buttons.length; i++) {
      const pressed = Boolean(gp.buttons[i]?.pressed);
      const wasPressed = this.captureBaselineButtons[i] ?? false;
      if (pressed && !wasPressed) {
        this.captureTarget = null;
        this.prevButtons.set(i, true);
        actions.onCaptureComplete(target, i);
        return;
      }
      if (!pressed && wasPressed) {
        this.captureBaselineButtons[i] = false;
      }
    }
  }
}
