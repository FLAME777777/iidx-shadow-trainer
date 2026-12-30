import { useEffect, useRef, useState } from 'react';
import { ControllerManager, loadControllerMapping, saveControllerMapping } from '../engine/gamepad';
import type { GamepadDebugSnapshot } from '../engine/gamepad';
import type { CaptureTarget, ControllerMapping } from '../engine/types';

interface ControllerInput {
  showControllerModal: boolean;
}

/** コントローラーの接続と、ボタンの割り当て */
export function useController({
  showControllerModal,
}: ControllerInput) {
  const [mapping, setMapping] = useState<ControllerMapping>(() => loadControllerMapping());
  const [connectedGamepad, setConnectedGamepad] = useState<string | null>(null);

  const [captureTarget, setCaptureTarget] = useState<CaptureTarget>(null);
  const [debugSnapshot, setDebugSnapshot] = useState<GamepadDebugSnapshot>({
    name: null,
    pressedButtons: [],
    axes: [],
  });

  const controllerRef = useRef<ControllerManager | null>(null);
  if (!controllerRef.current) controllerRef.current = new ControllerManager(mapping);

  useEffect(() => {
    controllerRef.current?.setMapping(mapping);
    saveControllerMapping(mapping);
  }, [mapping]);

  const handleCaptureComplete = (target: Exclude<CaptureTarget, null>, index: number) => {
    setCaptureTarget(null);
    setMapping((prev) => {
      if (target === 'scratchAxis') return { ...prev, scratchAxis: index };
      if (target === 'e1' || target === 'e2' || target === 'e3' || target === 'e4') {
        return { ...prev, [target]: index };
      }
      const keyIdx = Number(target.replace('key', '')) - 1;
      const nextKeys = [...prev.keys] as ControllerMapping['keys'];
      if (keyIdx >= 0 && keyIdx < 7) nextKeys[keyIdx] = index;
      return { ...prev, keys: nextKeys };
    });
  };

  useEffect(() => {
    if (!showControllerModal) return;
    const id = window.setInterval(() => {
      if (controllerRef.current) setDebugSnapshot(controllerRef.current.getDebugSnapshot());
    }, 80);
    return () => window.clearInterval(id);
  }, [showControllerModal]);

  return { controllerRef, handleCaptureComplete, setConnectedGamepad, connectedGamepad, mapping, debugSnapshot, captureTarget, setCaptureTarget, setMapping };
}
