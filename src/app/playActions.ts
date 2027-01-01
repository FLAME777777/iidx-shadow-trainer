import type { ControllerActions, OptionPanel } from '../engine/gamepad';
import type { Retry } from '../engine/quickRetry';
import type { RunOutcome } from '../engine/runTypes';
import type { PlaySettings } from '../engine/types';

/** 再生の最中や入力の中から呼ぶ操作。描画のたびに、最新の中身へ入れ替える */
export interface PlayActions {
  togglePlay: () => void;
  /** 曲を途中で終わらせて、FAILED の画面へ進む。全部のノーツを判定した後なら、最後まで通したことにする */
  stopSong: () => void;
  /** 「STAGE FAILED」が出ている間の、コントローラーからのやり直し */
  quickRetry: (kind: Retry) => void;
  toggleFhsMode: () => void;
  updateWhiteCover: (patch: Partial<Pick<PlaySettings, 'suddenPlus' | 'suddenEnabled' | 'lift'>>) => void;
  adjustHiSpeedByStep: (direction: 1 | -1) => void;
  handleCaptureComplete: ControllerActions['onCaptureComplete'];
  openResultModal: (outcome: RunOutcome) => void;
  bumpDailyPress: () => void;
  pausePlayback: () => void;
  /** ほかの窓へ切り替えた */
  leaveWindow: () => void;
  rerollChart: () => void;
  leaveOverlay: () => void;
  pressResult: (lane: number) => void;
  releaseResult: (lane: number) => void;
  pressReady: (lane: number) => void;
  /** START・SELECT を押している間の、オプションの画面 */
  holdOption: (from: 'pad' | 'keys', panel: OptionPanel) => void;
  pressOption: (lane: number, pressed: boolean) => void;
  turnOption: (amount: number) => void;
  /** 始まる前の空白をやめて、選ぶ画面へ戻る */
  leaveReady: () => void;
  /** 今の画面を1つ戻る。開いている窓があれば閉じる */
  back: () => void;
  resetHiSpeed: () => void;
  holdCountdown: () => void;
  endStartPause: () => void;
  /** 今始めると、どこからになるか。fresh は、先頭か、選んだ区間の頭から */
  startPoint: () => { startMs: number; fresh: boolean };
}

/** 今の対戦 */
export interface LiveMatch {
  chartHash: string;
  started: boolean;
  /** 画面が裏へ回った時刻 */
  hiddenAt?: number;
}
