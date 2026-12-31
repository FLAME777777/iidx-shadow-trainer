import type { RunStartKind } from './runTypes';

/** 続きから始められる一時停止（Space と画面のボタン）を使えるか。順位や記録を比べるものでは使えない（AID-008） */
export const canPause = ({ inMatch, isBms, startKind }: { inMatch: boolean; isBms: boolean; startKind: RunStartKind | null }): boolean =>
  !inMatch && (!isBms || startKind === 'loop');
