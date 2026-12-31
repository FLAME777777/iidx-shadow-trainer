import type { RefObject } from 'react';
import type { CalibrationTapHandler } from '../components/CalibrationModal';
import type { HandclapEngine } from '../engine/audio';
import type { ControllerActions, ControllerManager } from '../engine/gamepad';
import type { HoldMenu } from '../engine/holdMenu';
import type { PlaySession } from '../engine/playSession';
import type { PlaySettings } from '../engine/types';
import { pressMenu, turnMenu } from '../menuInput';
import type { LiveMatch, PlayActions } from './playActions';

export interface PadContext {
  viewRef: RefObject<'home' | 'play'>;
  overlayRef: RefObject<boolean>;
  showCalibrationModalRef: RefObject<boolean>;
  showControllerModalRef: RefObject<boolean>;
  settingsRef: RefObject<PlaySettings>;
  actionsRef: RefObject<PlayActions>;
  calibrationTapRef: RefObject<CalibrationTapHandler | null>;
  menuRef: RefObject<HTMLElement | null>;
  controlSectionRef: RefObject<HTMLElement | null>;
  menu: HoldMenu;
  matchRef: RefObject<LiveMatch | null>;
  /** 始まる前の空白にいる間だけ、入っている */
  cancelStartRef: RefObject<(() => void) | null>;
  session: PlaySession;
  setConnectedGamepad: (name: string | null) => void;
  toJudgeMs: (audibleChartMs: number) => number;
  getAudibleChartMs: (perfMs?: number) => number;
}

/** コントローラーの操作を、今開いている画面に合わせて振り分ける */
export function padActions(c: PadContext, engine: HandclapEngine, controller: ControllerManager, nowMs: number): ControllerActions {
  const actions = c.actionsRef.current;
  const playView = (): boolean => c.viewRef.current === 'play' && !c.showCalibrationModalRef.current;
  /** プレイ画面で、上に何も開いていない */
  const onPlay = (): boolean => playView() && !c.overlayRef.current;
  /** 皿を右へ回したときに正 */
  const outward = (): number => (c.settingsRef.current.side === '1P' ? -1 : 1);

  return {
    isPlaying: () => onPlay() && engine.isPlaying(),
    menu: () =>
      !onPlay() || c.showControllerModalRef.current || engine.isPlaying()
        ? null
        : {
            press: () => c.menu.press(nowMs),
            release: () => c.menu.release(nowMs),
            next: () => actions.nextMenuTab(),
            key: (lane) => actions.pressMenuKey(lane, controller.isHeld('e1')),
            scratch: () => c.menu.use(),
          },
    onTogglePlay: () => {
      if (onPlay()) actions.togglePlay();
    },
    isOver: () => c.matchRef.current === null && c.session.isOver,
    onStopSong: (chord) => {
      if (!onPlay() || c.matchRef.current) return;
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
      const scrollPx = scaledDelta * outward() * 4.5;
      const scroll = (el: Element | null): void => {
        if (el) el.scrollTop += scrollPx;
      };
      if (c.showControllerModalRef.current || c.overlayRef.current) return scroll(document.querySelector('.modal-card'));
      if (c.viewRef.current === 'home') {
        if (!turnMenu(scaledDelta * outward())) scroll(document.querySelector('.home-container'));
        return;
      }
      scroll(c.menuRef.current ?? c.controlSectionRef.current);
    },
    onAdjustHiSpeed: (direction) => {
      if (onPlay()) actions.adjustHiSpeedByStep(direction);
    },
    onRerollChart: () => {
      if (onPlay()) actions.rerollChart();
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
        else if (!c.showControllerModalRef.current) actions.pressResult(lane);
        return;
      }
      if (c.viewRef.current === 'home') {
        if (pressed && !c.showControllerModalRef.current) pressMenu(lane);
        return;
      }
      if (!engine.isPlaying() || engine.getCountdownMs() > 0) {
        if (pressed && !c.showControllerModalRef.current) actions.pressReady(lane);
        return;
      }
      if (pressed) actions.bumpDailyPress();
      const chartMs = c.toJudgeMs(c.getAudibleChartMs(perfTimeMs));
      c.session.input({ lane, kind, source: 'gamepad', chartMs, perfMs: perfTimeMs, deviceMs: deviceTimeMs, quantMs: frameDeltaMs }, c.settingsRef.current.judgeEnabled);
      if (pressed) engine.pressKeySound(lane, c.toJudgeMs(c.getAudibleChartMs(perfTimeMs)));
    },
  };
}
