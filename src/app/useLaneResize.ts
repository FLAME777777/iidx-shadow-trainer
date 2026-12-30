import type { Dispatch, PointerEvent as ReactPointerEvent, SetStateAction } from 'react';
import { useState } from 'react';
import { clampLanePct, laneShapeOf } from '../engine/lanePresets';
import type { PlaySettings } from '../engine/types';
import { usePlayFit } from '../frameFit';

interface LaneResizeInput {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  /** 再生中は幅を変えられない */
  locked: boolean;
}

/** レーンの置き場所。境目をドラッグすると「自分で調整」に切り替わる */
export function useLaneResize({ settings, setSettings, locked }: LaneResizeInput) {
  const [isResizing, setIsResizing] = useState(false);
  const fit = usePlayFit(settings);

  const handleResizeStart = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (locked) return;
    e.preventDefault();
    const startX = e.clientX;
    const startPct = laneShapeOf(settings).width * 100;
    const pctPerPx = ((settings.side === '1P' ? 1 : -1) * 100) / ((window.innerHeight * 16) / 9);
    setIsResizing(true);
    const onMove = (ev: PointerEvent) => {
      const laneWidthPct = clampLanePct(startPct + (ev.clientX - startX) * pctPerPx);
      setSettings((s) => ({
        ...s,
        lanePreset: 'custom',
        laneBase: s.lanePreset === 'custom' ? s.laneBase : s.lanePreset,
        laneWidthPct,
      }));
    };
    const onUp = () => {
      setIsResizing(false);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const resetLane = () => {
    if (!locked) setSettings((s) => ({ ...s, lanePreset: 'ac' }));
  };

  return { isResizing, fit, handleResizeStart, resetLane };
}
