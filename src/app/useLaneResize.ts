import type { Dispatch, PointerEvent as ReactPointerEvent, SetStateAction } from 'react';
import { useState } from 'react';
import type { PlaySettings } from '../engine/types';
import { useFrameFit } from '../frameFit';

interface LaneResizeInput {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
}

/** レーンの幅。ふだんは画面に合わせ、端をドラッグすると好きな幅にする */
export function useLaneResize({
  settings,
  setSettings,
}: LaneResizeInput) {
  const [isResizing, setIsResizing] = useState(false);

  const fit = useFrameFit();
  const laneWidth = settings.laneAuto ? fit.laneWidth : settings.laneWidth;

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    const startX = e.clientX;
    const startW = laneWidth;
    const dir = settings.side === '1P' ? 1 : -1;
    setIsResizing(true);
    const onMove = (ev: PointerEvent) => {
      const nextW = Math.max(220, Math.min(720, Math.round(startW + (ev.clientX - startX) * dir)));
      setSettings((s) => ({ ...s, laneWidth: nextW, laneAuto: false }));
    };
    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return { isResizing, fit, laneWidth, handleResizeStart };
}
