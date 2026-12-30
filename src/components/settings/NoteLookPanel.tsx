import type { Dispatch, SetStateAction } from 'react';
import type { PlaySettings } from '../../engine/types';
import { NoteColorPanel } from '../NoteColorPanel';
import { NoteDesignPanel } from '../NoteDesignPanel';

interface NoteLookPanelProps {
  settings: PlaySettings;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
}

/** ノーツの見た目 */
export function NoteLookPanel({
  settings,
  setSettings,
}: NoteLookPanelProps) {
  return (
    <div className="panel">
      <div className="panel-header">
        <h2 className="panel-title">ノーツのデザインと色</h2>
      </div>
      <NoteDesignPanel
        settings={settings}
        onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
      />
      <NoteColorPanel
        settings={settings}
        onChange={(patch) => setSettings((s) => ({ ...s, ...patch }))}
      />
    </div>
  );
}
