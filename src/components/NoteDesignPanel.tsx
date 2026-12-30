import { useEffect, useRef } from 'react';
import { NOTE_DESIGNS, NOTE_HEIGHT, drawNoteCap } from '../engine/noteDesign';
import { InlineNumberInput } from './InlineNumberInput';
import type { NoteColors, PlaySettings } from '../engine/types';

type DesignSettings = Pick<
  PlaySettings,
  'colors' | 'noteDesign' | 'cnDesign' | 'noteHeightPx' | 'frameEnabled' | 'fullComboEffect'
>;

const PREVIEW: { label: string; design: 'noteDesign' | 'cnDesign'; keys: (keyof NoteColors)[] }[] = [
  { label: 'ノーツ', design: 'noteDesign', keys: ['scratch', 'whiteKey', 'blueKey'] },
  { label: 'CN の端', design: 'cnDesign', keys: ['cnScratch', 'cnWhite', 'cnBlue'] },
];
const WIDTHS = [78, 40, 33];
const VIEW = { w: 380, h: 40 };

function NotePreview({ settings }: { settings: DesignSettings }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const { colors, noteDesign, cnDesign, noteHeightPx } = settings;
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = VIEW.w * dpr;
    canvas.height = VIEW.h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0a0a0e';
    ctx.fillRect(0, 0, VIEW.w, VIEW.h);
    const h = Math.min(noteHeightPx, 20);
    PREVIEW.forEach((group, g) => {
      let x = 12 + g * 190;
      ctx.fillStyle = '#94a3b8';
      ctx.font = '10px sans-serif';
      ctx.fillText(group.label, x, 11);
      group.keys.forEach((key, i) => {
        const design = group.design === 'noteDesign' ? noteDesign : cnDesign;
        drawNoteCap(ctx, design, colors[key], x, 34, WIDTHS[i], h);
        x += WIDTHS[i] + 4;
      });
    });
  }, [colors, noteDesign, cnDesign, noteHeightPx]);
  return <canvas ref={ref} style={{ width: VIEW.w, height: VIEW.h, maxWidth: '100%', borderRadius: 6 }} />;
}

/** ノーツの形・太さと、枠・フルコンボ演出の設定 */
export function NoteDesignPanel({
  settings,
  onChange,
}: {
  settings: DesignSettings;
  onChange: (patch: Partial<DesignSettings>) => void;
}) {
  const row = <T,>(label: string, options: { id: T; label: string }[], value: T, set: (v: T) => void) => (
    <div className="inline-row" style={{ marginBottom: 8 }} role="group" aria-label={label}>
      <span className="panel-sub">{label}:</span>
      {options.map((o) => (
        <button
          key={o.label}
          className={`pill ${value === o.id ? 'active' : ''}`}
          style={{ padding: '4px 10px', fontSize: 12 }}
          aria-pressed={value === o.id}
          onClick={() => set(o.id)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
  const onOff = [
    { id: true, label: '表示' },
    { id: false, label: 'なし' },
  ];
  return (
    <div style={{ marginBottom: 12 }}>
      <NotePreview settings={settings} />
      <div style={{ height: 8 }} />
      {row('ノーツのデザイン', NOTE_DESIGNS, settings.noteDesign, (noteDesign) => onChange({ noteDesign }))}
      {row('CN の始点・終点', NOTE_DESIGNS, settings.cnDesign, (cnDesign) => onChange({ cnDesign }))}
      <div className="field" style={{ marginBottom: 8, maxWidth: 380 }}>
        <div className="field-head">
          <span>ノーツの厚さ（1080p の画面での px。本家は {NOTE_HEIGHT.default}）</span>
          <InlineNumberInput value={settings.noteHeightPx} min={NOTE_HEIGHT.min} max={NOTE_HEIGHT.max} step={1} unit="px" onChange={(noteHeightPx) => onChange({ noteHeightPx })} />
        </div>
        <input type="range" aria-label="ノーツの厚さ" min={NOTE_HEIGHT.min} max={NOTE_HEIGHT.max} step={1} value={settings.noteHeightPx} onChange={(e) => onChange({ noteHeightPx: Number(e.target.value) })} />
      </div>
      {row('枠と台座', onOff, settings.frameEnabled, (frameEnabled) => onChange({ frameEnabled }))}
      {row('フルコンボの演出', onOff, settings.fullComboEffect, (fullComboEffect) => onChange({ fullComboEffect }))}
    </div>
  );
}
