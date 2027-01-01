import type { RefObject } from 'react';
import type { CalibrationTapHandler } from '../components/CalibrationModal';
import type { HandclapEngine } from '../engine/audio';
import type { ControllerActions } from '../engine/gamepad';
import type { SettingsMenu } from '../engine/settingsMenu';
import type { PlaySession } from '../engine/playSession';
import type { PlaySettings } from '../engine/types';
import { eachTurn, menuHandler } from '../menuInput';
import { pressFocus, turnFocus } from './focusNav';
import type { LiveMatch, PlayActions } from './playActions';

export interface PadContext {
  viewRef: RefObject<'home' | 'play'>;
  overlayRef: RefObject<boolean>;
  showCalibrationModalRef: RefObject<boolean>;
  showControllerModalRef: RefObject<boolean>;
  settingsRef: RefObject<PlaySettings>;
  actionsRef: RefObject<PlayActions>;
  calibrationTapRef: RefObject<CalibrationTapHandler | null>;
  menu: SettingsMenu;
  matchRef: RefObject<LiveMatch | null>;
  /** 始まる前の空白にいる間だけ、入っている */
  cancelStartRef: RefObject<(() => void) | null>;
  session: PlaySession;
  setConnectedGamepad: (name: string | null) => void;
  toJudgeMs: (audibleChartMs: number) => number;
  getAudibleChartMs: (perfMs?: number) => number;
}

/** 止まっている画面の鍵盤。自分で動きを決めている画面がなければ、ボタンを選ぶ */
export function pressMenu(lane: number, back: () => void): void {
  const handler = menuHandler();
  if (handler) handler.key(lane);
  else pressFocus(lane, back);
}

/** コントローラーの操作を、今開いている画面に合わせて振り分ける */
export function padActions(c: PadContext, engine: HandclapEngine): ControllerActions {
  const actions = c.actionsRef.current;
  const playView = (): boolean => c.viewRef.current === 'play' && !c.showCalibrationModalRef.current;
  /** プレイ画面で、上に何も開いていない */
  const onPlay = (): boolean => playView() && !c.overlayRef.current;
  /** 始める操作をしてから、譜面が流れ始めるまで */
  const waiting = (): boolean => onPlay() && c.cancelStartRef.current !== null;
  const homeExtra = (button: 'e3' | 'e4'): void => {
    if (c.viewRef.current === 'home' && !c.overlayRef.current && !c.showControllerModalRef.current) menuHandler()?.extra?.(button);
  };
  /** 皿を右へ回したときに正 */
  const outward = (): number => (c.settingsRef.current.side === '1P' ? -1 : 1);

  return {
    isPlaying: () => onPlay() && engine.isPlaying(),
    menu: () =>
      engine.isPlaying() || waiting() || c.matchRef.current
        ? null
        : {
            hold: (panel) => actions.holdOption('pad', c.showCalibrationModalRef.current || c.showControllerModalRef.current || c.overlayRef.current ? 0 : panel),
            option: (lane, pressed) => actions.pressOption(lane, pressed),
            turnOption: (amount) => actions.turnOption(amount * outward()),
          },
    isWaiting: waiting,
    onTogglePlay: () => {
      if (onPlay()) actions.togglePlay();
      else homeExtra('e3');
    },
    isOver: () => c.matchRef.current === null && c.session.isOver,
    onStopSong: (chord) => {
      if (!onPlay() || c.matchRef.current) return;
      if (waiting()) return actions.leaveReady();
      // 押し始めに切り替わった FHS を、元に戻してから終わらせる
      if (chord) actions.toggleFhsMode();
      actions.stopSong();
    },
    onToggleSudden: () => {
      if (onPlay()) actions.updateWhiteCover({ suddenEnabled: !c.settingsRef.current.suddenEnabled });
    },
    onToggleFhs: () => {
      if (onPlay()) actions.toggleFhsMode();
    },
    onAdjustCoverByScratch: (deltaSteps) => {
      if (!onPlay()) return;
      const { suddenEnabled, suddenPlus, lift } = c.settingsRef.current;
      const moveDownSteps = deltaSteps * outward();
      actions.updateWhiteCover(suddenEnabled ? { suddenPlus: suddenPlus + moveDownSteps } : { lift: lift - moveDownSteps });
    },
    onScratchScroll: (scaledDelta) => {
      if (c.showCalibrationModalRef.current) return;
      const top = menuHandler();
      const handler = top?.overlay || (c.viewRef.current === 'home' && !c.overlayRef.current && !c.showControllerModalRef.current) ? top : null;
      eachTurn(scaledDelta * outward(), handler ? handler.turn : turnFocus);
    },
    onAdjustHiSpeed: (direction) => {
      if (onPlay()) actions.adjustHiSpeedByStep(direction);
    },
    onRerollChart: () => {
      if (onPlay()) actions.rerollChart();
      else homeExtra('e4');
    },
    onConnectionChange: (name) => {
      c.setConnectedGamepad(name);
      // 抜けたまま流れ続けると、残りが全部見逃しになる。対戦は止められない
      if (name === null && engine.isPlaying() && !c.matchRef.current) actions.pausePlayback();
    },
    onCaptureComplete: (target, index) => actions.handleCaptureComplete(target, index),
    onLaneInput: (lane, kind, perfTimeMs, frameDeltaMs, deviceTimeMs) => {
      const pressed = kind === 'press';
      if (c.showCalibrationModalRef.current) {
        if (pressed) c.calibrationTapRef.current?.('gamepad', perfTimeMs, frameDeltaMs);
        return;
      }
      if (c.overlayRef.current) {
        if (!pressed) actions.releaseResult(lane);
        else if (c.showControllerModalRef.current) pressFocus(lane, actions.back);
        else actions.pressResult(lane);
        return;
      }
      if (c.viewRef.current === 'home') {
        if (!pressed) return;
        if (c.showControllerModalRef.current) pressFocus(lane, actions.back);
        else pressMenu(lane, actions.back);
        return;
      }
      if (!engine.isPlaying() || engine.getCountdownMs() > 0) {
        if (pressed && (c.menu.visible || c.showControllerModalRef.current)) pressFocus(lane, actions.back);
        else if (pressed) actions.pressReady(lane);
        return;
      }
      if (pressed) actions.bumpDailyPress();
      const chartMs = c.toJudgeMs(c.getAudibleChartMs(perfTimeMs));
      c.session.input({ lane, kind, source: 'gamepad', chartMs, perfMs: perfTimeMs, deviceMs: deviceTimeMs, quantMs: frameDeltaMs }, c.settingsRef.current.judgeEnabled);
      if (pressed) engine.pressKeySound(lane, c.toJudgeMs(c.getAudibleChartMs(perfTimeMs)));
    },
  };
}
