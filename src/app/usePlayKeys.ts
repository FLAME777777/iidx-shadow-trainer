import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useEffect } from 'react';
import type { HandclapEngine } from '../engine/audio';
import { normalizeEventTimestamp } from '../engine/clock';
import type { FrameLog } from '../engine/frameLog';
import type { ControllerManager } from '../engine/gamepad';
import type { HoldMenu } from '../engine/holdMenu';
import { KeyboardInput, laneOfCode } from '../engine/keyboard';
import type { KeyboardActions, KeyboardMapping } from '../engine/keyboard';
import type { PlaySession } from '../engine/playSession';
import type { PlaySettings } from '../engine/types';
import { keyMenu, pressMenu } from '../menuInput';
import { input } from '../platform/input';
import { onLeaving } from '../platform/leaving';
import type { KeyPress } from '../platform/input';
import type { LiveMatch, PlayActions } from './playActions';

interface PlayKeysInput {
  audioRef: RefObject<HandclapEngine | null>;
  controllerRef: RefObject<ControllerManager | null>;
  showCalibrationModalRef: RefObject<boolean>;
  showControllerModalRef: RefObject<boolean>;
  overlayRef: RefObject<boolean>;
  actionsRef: RefObject<PlayActions>;
  viewRef: RefObject<'home' | 'play'>;
  session: PlaySession;
  toJudgeMs: (audibleChartMs: number) => number;
  getAudibleChartMs: (perfMs?: number) => number;
  settingsRef: RefObject<PlaySettings>;
  matchRef: RefObject<LiveMatch | null>;
  frameLog: FrameLog;
  titleRef: RefObject<string | null>;
  setMatchNotice: Dispatch<SetStateAction<string | null>>;
  keyboardMappingRef: RefObject<KeyboardMapping>;
  menu: HoldMenu;
  /** Enter（E1 に当たる）を押している間 */
  enterHeldRef: RefObject<boolean>;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
}

/** キーボードでの演奏と画面の操作。画面が裏へ回ったときの後始末もする */
export function usePlayKeys({
  audioRef,
  controllerRef,
  showCalibrationModalRef,
  showControllerModalRef,
  overlayRef,
  actionsRef,
  viewRef,
  session,
  toJudgeMs,
  getAudibleChartMs,
  settingsRef,
  matchRef,
  frameLog,
  titleRef,
  setMatchNotice,
  keyboardMappingRef,
  menu,
  enterHeldRef,
  setSettings,
}: PlayKeysInput) {
  useEffect(() => {
    const keyboard = new KeyboardInput();
    /** 叩いた時刻。イベントの時刻を使うので、処理が遅れても判定はずれない */
    let perfMs = 0;
    const playingAny = () => Boolean(audioRef.current?.isPlaying());
    const isPlayingNow = () => Boolean(audioRef.current?.isPlaying()) && audioRef.current!.getCountdownMs() <= 0;
    const actions: KeyboardActions = {
      lane: (lane, kind) => {
        controllerRef.current?.setKeyboardLane(lane, kind === 'press');
        if (showCalibrationModalRef.current || showControllerModalRef.current) return;
        if (kind === 'press' && overlayRef.current) return actionsRef.current.pressResult(lane);
        if (kind === 'press' && viewRef.current === 'home') return void pressMenu(lane);
        if (viewRef.current !== 'play' || overlayRef.current) return;
        if (!isPlayingNow()) {
          if (kind === 'press' && !actionsRef.current.pressMenuKey(lane, false)) actionsRef.current.pressReady(lane);
          return;
        }
        if (kind === 'press') actionsRef.current.bumpDailyPress();
        session.input(
          { lane, kind, source: 'keyboard', chartMs: toJudgeMs(getAudibleChartMs(perfMs)), perfMs, quantMs: 0 },
          settingsRef.current.judgeEnabled
        );
        if (kind === 'press') audioRef.current?.pressKeySound(lane, toJudgeMs(getAudibleChartMs(perfMs)));
      },
      toggleSudden: () => actionsRef.current.updateWhiteCover({ suddenEnabled: !settingsRef.current.suddenEnabled }),
      toggleFhs: () => actionsRef.current.toggleFhsMode(),
      adjustHiSpeed: (direction) => actionsRef.current.adjustHiSpeedByStep(direction),
      moveCover: (steps) => {
        const { suddenEnabled, suddenPlus, lift } = settingsRef.current;
        actionsRef.current.updateWhiteCover(suddenEnabled ? { suddenPlus: suddenPlus + steps } : { lift: lift - steps });
      },
    };
    const releaseAllKeyboardLanes = () => {
      perfMs = performance.now();
      keyboard.releaseAll(actions);
      enterHeldRef.current = false;
    };
    /** 止まっているプレイ画面で、設定を開けるか */
    const canOpenMenu = () => viewRef.current === 'play' && !overlayRef.current && !showCalibrationModalRef.current && !showControllerModalRef.current && !audioRef.current?.isPlaying();
    const onVisibilityChange = () => {
      const match = matchRef.current;
      if (document.hidden) {
        releaseAllKeyboardLanes();
        if (!match) return;
        // 対戦は止めない。打てなかったノーツが見逃しになるだけで、得にはならない
        match.hiddenAt = performance.now();
        frameLog.pause();
        titleRef.current ??= document.title;
        document.title = '対戦中です。戻ってください';
      } else {
        if (titleRef.current !== null) document.title = titleRef.current;
        titleRef.current = null;
        if (!match?.hiddenAt) return;
        const seconds = Math.round((performance.now() - match.hiddenAt) / 1000);
        match.hiddenAt = undefined;
        if (match.started) setMatchNotice(`${seconds}秒間、画面が裏に回っていました。その間のノーツは見逃しになります。`);
      }
    };
    const onKeyDown = (e: KeyPress) => {
      if (e.defaultPrevented || showCalibrationModalRef.current || showControllerModalRef.current) return;
      const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLTextAreaElement;
      const onButton = e.target instanceof HTMLElement && e.target.closest('button, a, summary') !== null;
      const lanes = keyboardMappingRef.current.sides[settingsRef.current.side];
      if (overlayRef.current) {
        if (e.code === 'Escape' || e.code === 'Backspace') actionsRef.current.leaveOverlay();
        else if (e.repeat || typing || e.ctrlKey || e.metaKey) return;
        else if (e.code === 'Enter' && !onButton) actionsRef.current.pressResult(1);
        else actionsRef.current.pressResult(laneOfCode(lanes, e.code) ?? 0);
        return;
      }
      if (typing) return;
      if (viewRef.current === 'home') {
        // 選んでいるボタンの Enter は、そのボタンを押すために残す
        if (e.ctrlKey || e.metaKey || (e.code === 'Enter' && onButton)) return;
        const lane = e.repeat ? null : laneOfCode(lanes, e.code);
        if (keyMenu(e.code) || (lane !== null && pressMenu(lane))) e.preventDefault();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        actionsRef.current.togglePlay();
        return;
      }
      // Tab は E1、Backspace は E2 に当たる。Shift＋Tab は、ふつうの移動のまま
      if (e.code === 'Tab' && !e.shiftKey && !e.altKey && !e.ctrlKey && canOpenMenu()) {
        e.preventDefault();
        if (!e.repeat) menu.press(performance.now());
        return;
      }
      if (menu.visible && (e.code === 'Escape' || e.code === 'Backspace')) {
        if (e.code === 'Escape') menu.set(false);
        else if (!e.repeat) actionsRef.current.nextMenuTab();
        return;
      }
      if (e.code === 'Escape' && settingsRef.current.theaterMode) {
        setSettings((s) => ({ ...s, theaterMode: false }));
        return;
      }
      if ((e.code === 'Escape' || e.code === 'Backspace') && !e.repeat && !keyboard.modified()) return actionsRef.current.pressReady(2);
      const mapping = keyboardMappingRef.current;
      if (controllerRef.current?.isConnected() && !mapping.always) {
        // 鍵盤は休んでいても、始める・戻るの移動にはキーボードも使える
        const lane = laneOfCode(lanes, e.code);
        if (lane && !e.repeat && !e.ctrlKey && !e.metaKey && !playingAny() && !actionsRef.current.pressMenuKey(lane, false)) actionsRef.current.pressReady(lane);
        return;
      }
      // 止まっている間の Enter は、選んでいるボタンを押すために残す
      if (e.code === 'Enter' && !audioRef.current?.isPlaying() && e.target instanceof HTMLButtonElement) return;
      perfMs = normalizeEventTimestamp(e.timeStamp, performance.now());
      // Ctrl も皿に使う。Ctrl＋S や Ctrl＋D でブラウザの機能が出ないように止める
      const playing = audioRef.current?.isPlaying();
      if ((e.ctrlKey || e.metaKey) && !playing) return;
      if (keyboard.down(e.code, e.repeat, perfMs, mapping.sides[settingsRef.current.side], actions)) e.preventDefault();
      enterHeldRef.current = keyboard.modified();
    };
    const onKeyUp = (e: KeyPress) => {
      if (e.code === 'Tab') menu.release(performance.now());
      if (overlayRef.current) actionsRef.current.releaseResult(laneOfCode(keyboardMappingRef.current.sides[settingsRef.current.side], e.code) ?? 0);
      perfMs = normalizeEventTimestamp(e.timeStamp, performance.now());
      keyboard.up(e.code, actions);
      enterHeldRef.current = keyboard.modified();
    };
    const stopKeys = input.listenKeys({ down: onKeyDown, up: onKeyUp });
    window.addEventListener('blur', releaseAllKeyboardLanes);
    document.addEventListener('visibilitychange', onVisibilityChange);
    const stopLeaving = onLeaving(() => {
      if (!matchRef.current) actionsRef.current.leaveWindow();
    });
    return () => {
      stopKeys();
      stopLeaving();
      window.removeEventListener('blur', releaseAllKeyboardLanes);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [menu, enterHeldRef]);
}
