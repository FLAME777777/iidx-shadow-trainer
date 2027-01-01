import { useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';
import { pressFocus, turnFocus } from '../app/focusNav';
import { bmsSongs } from '../bmsSongs';
import { removeEdit, saveEdit, setDraft, songOfEdit, editedCharts } from '../editedSongs';
import type { EditedChart } from '../editedSongs';
import { bmsToChart, readBmsChart } from '../engine/bms/bmsChart';
import type { BmsSong } from '../engine/bms/bmsFile';
import { SNAPS, clearRange, copyRange, mirrorRange, noteAt, pasteAt, putNote, removeNote, snapTo, toggleNote, tooClose } from '../engine/bms/chartEdit';
import { decodeBms, parseBms } from '../engine/bms/parseBms';
import type { ParsedBms } from '../engine/bms/parseBms';
import { encodeBms, writeBms } from '../engine/bms/writeBms';
import type { EditNote } from '../engine/bms/writeBms';
import { beatToTimeMs } from '../engine/generator';
import type { ChartData } from '../engine/types';
import { takeMenu } from '../menuInput';
import type { MenuHandler } from '../menuInput';
import { saveFile } from '../platform/files';
import { input } from '../platform/input';
import type { KeyPress } from '../platform/input';

const LANES = [0, 1, 2, 3, 4, 5, 6, 7];
/** レーンの幅の比。皿を広くする */
const WIDTHS = [1.7, 1, 1, 1, 1, 1, 1, 1];
const TOTAL = WIDTHS.reduce((a, b) => a + b, 0);
const LEFT = WIDTHS.map((_, i) => WIDTHS.slice(0, i).reduce((a, b) => a + b, 0) / TOTAL);
const NOTE_H = 8;
const UNDO_MAX = 200;
/** カーソルの位置。下からの割合 */
const CURSOR = 0.25;

interface Draft {
  /** 音の元になる曲と、その譜面の文 */
  base: BmsSong;
  original: string;
  parsed: ParsedBms;
  /** 保存してある譜面を直しているとき */
  editId: string | null;
  title: string;
  level: string;
  notes: EditNote[];
  undo: EditNote[][];
  redo: EditNote[][];
  at: number;
  saved: boolean;
}
/** 試しに遊んで戻ってきたときに、続きから直せるように残す */
let kept: Draft | null = null;
export const hasDraft = (): boolean => kept !== null;

const notesOf = (p: ParsedBms): EditNote[] => p.notes.map((n) => ({ t: n.t, l: n.l, ...(n.end === undefined ? {} : { end: n.end }) }));

/** 選んだ譜面から作り始める。作った譜面を選んだら、その続き */
export async function beginEdit(song: BmsSong): Promise<void> {
  const own = editedCharts.get().find((e) => songOfEditMd5(e) === song.md5);
  const base = own ? bmsSongs.get().get(own.base) : song;
  if (!base) throw new Error('元の曲が手元にありません');
  const original = decodeBms(new Uint8Array(await base.file.arrayBuffer()));
  const parsed = parseBms(original);
  kept = {
    base, original, parsed, editId: own?.id ?? null, title: own?.title ?? `${song.title} [自作]`, level: own?.level ?? song.level,
    notes: notesOf(own ? parseBms(own.text) : parsed), undo: [], redo: [], at: 0, saved: own !== undefined,
  };
}
const songOfEditMd5 = (e: EditedChart): string | null => {
  const base = bmsSongs.get().get(e.base);
  return base ? songOfEdit(e, base).md5 : null;
};

interface EditorViewProps {
  /** startMs から、試しに遊ぶ */
  onTest: (chart: ChartData, startMs: number) => void;
  /** 曲を選び直す */
  onClose: () => void;
}

/** 譜面を作る画面（docs/specs/editor.md の EDIT） */
export function EditorView({ onTest, onClose }: EditorViewProps) {
  const [draft, setState] = useState(() => kept!);
  const update = (patch: Partial<Draft>) => setState((d) => (kept = { ...d, ...patch }));
  const { base, original, parsed, notes, at, title, level } = draft;
  const [snap, setSnap] = useState<number>(16);
  /** 1拍の高さ（px） */
  const [zoom, setZoom] = useState(90);
  const [long, setLong] = useState(false);
  /** ロングの始点だけ置いた所 */
  const [open, setOpen] = useState<{ l: number; t: number } | null>(null);
  const [copy, setCopy] = useState<EditNote[] | null>(null);
  const [message, setMessage] = useState<{ text: string; bad?: boolean } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 480, h: 640 });
  const drag = useRef<{ note: EditNote | null; l: number; t: number; moved: boolean } | null>(null);
  /** コントローラーで、譜面の代わりに右のボタンを選んでいる */
  const [onButtons, setOnButtons] = useState(false);
  /** 取り返しのつかない操作は、同じボタンを2回押す */
  const [sure, setSure] = useState<'close' | 'delete' | null>(null);
  const [ghost, setGhost] = useState<EditNote | null>(null);

  const bars = useMemo(() => {
    const list = [...parsed.bars];
    const last = Math.max(0, ...notes.map((n) => n.end ?? n.t), ...parsed.notes.map((n) => n.t));
    while (list.at(-1)! <= last + 4) list.push(list.at(-1)! + 4);
    return list;
  }, [parsed, notes]);
  const end = bars.at(-1)!;
  const msAt = (beat: number) => beatToTimeMs(parsed.timeline, beat);
  const close = useMemo(() => new Set(tooClose(notes, msAt).map((t) => t.toFixed(4))), [notes, parsed]);

  const change = (next: EditNote[]) => update({ notes: next, undo: [...draft.undo.slice(1 - UNDO_MAX), notes], redo: [], saved: false });
  const undo = () => draft.undo.length > 0 && update({ notes: draft.undo.at(-1)!, undo: draft.undo.slice(0, -1), redo: [...draft.redo, notes], saved: false });
  const redo = () => draft.redo.length > 0 && update({ notes: draft.redo.at(-1)!, redo: draft.redo.slice(0, -1), undo: [...draft.undo, notes], saved: false });
  const moveTo = (t: number) => update({ at: Math.max(0, Math.min(end, t)) });
  /** 次の目盛りへ。小節の長さが半端でも、小節線には必ず止まる */
  const step = (by: number) => {
    const now = snapTo(at, snap, bars);
    const size = 4 / snap;
    const before = bars.findLast((b) => b < now - 1e-4);
    const after = bars.find((b) => b > now + 1e-4);
    moveTo(by > 0 ? Math.min(now + size, after ?? now + size) : snapTo(Math.max(now - size, before ?? 0), snap, bars));
  };
  const nextBar = () => moveTo(range[1]);
  const lastBar = () => moveTo(bars[at > range[0] + 1e-4 ? barIndex : Math.max(0, barIndex - 1)]);
  const barIndex = Math.max(0, bars.findLastIndex((b) => b <= at + 1e-4));
  const range = [bars[barIndex], bars[barIndex + 1] ?? bars[barIndex] + 4] as const;

  /** カーソルの位置で、鍵を1つ打つ。ロングのときは、2回目で終点になる */
  const press = (l: number) => {
    const t = snapTo(at, snap, bars);
    if (!long) return change(toggleNote(notes, l, t));
    const there = noteAt(notes, l, t);
    if (!open && there) return change(removeNote(notes, there));
    if (!open || open.l !== l || open.t >= t) return setOpen({ l, t });
    change(putNote(notes, { ...open, end: t }));
    setOpen(null);
  };

  const build = () => {
    const text = writeBms(original, notes, { title, level });
    // 書いたものを読み直して、置いた数と同じかを確かめる
    const read = parseBms(text);
    if (read.notes.length !== notes.length) throw new Error(`書き出した譜面のノーツの数が合いません（${notes.length} → ${read.notes.length}）`);
    return text;
  };
  const guard = (task: () => void | Promise<void>) => async () => {
    setMessage(null);
    try {
      if (notes.length === 0) throw new Error('ノーツがありません');
      if (!notes.some((n) => n.l >= 6)) throw new Error('6鍵か7鍵のノーツを1つ以上置いてください（ないと、5鍵の譜面とみなされます）');
      await task();
    } catch (e) {
      setMessage({ text: e instanceof Error ? e.message : String(e), bad: true });
    }
  };
  const test = guard(async () => {
    const song = songOfEdit({ id: 'draft', title, artist: base.artist, level, text: build() }, base);
    setDraft(song);
    const { data } = readBmsChart(new Uint8Array(await song.file.arrayBuffer()));
    onTest(bmsToChart(data, { kind: 'bms', md5: song.md5, title, artist: base.artist, level }), at <= 0 ? 0 : msAt(range[0]));
  });
  const save = guard(async () => {
    const id = draft.editId ?? crypto.randomUUID();
    await saveEdit({ id, base: base.md5, baseTitle: base.title, title, artist: base.artist, level, text: build(), updatedAt: Date.now() });
    update({ editId: id, saved: true });
    setMessage({ text: '保存しました。BMS 選曲の「自分で作った譜面」から遊べます' });
  });
  const exportFile = guard(() => saveFile(new Blob([encodeBms(build())]), `${title.replace(/[\\/:*?"<>|]/g, '_')}.bms`));

  useEffect(() => {
    const box = canvasRef.current!.parentElement!;
    const watch = new ResizeObserver(() => setSize({ w: box.clientWidth, h: box.clientHeight }));
    watch.observe(box);
    return () => watch.disconnect();
  }, []);

  const yOf = (t: number) => size.h * (1 - CURSOR) - (t - at) * zoom;
  const place = (e: PointerEvent) => {
    const box = canvasRef.current!.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    return { l: LANES.findLast((i) => x >= LEFT[i]) ?? 0, t: at + (size.h * (1 - CURSOR) - (e.clientY - box.top)) / zoom };
  };
  useEffect(() => {
    const canvas = canvasRef.current!;
    const scale = window.devicePixelRatio || 1;
    canvas.width = size.w * scale;
    canvas.height = size.h * scale;
    const c = canvas.getContext('2d')!;
    c.setTransform(scale, 0, 0, scale, 0, 0);
    c.fillStyle = '#0b0f19';
    c.fillRect(0, 0, size.w, size.h);
    const x = (l: number) => LEFT[l] * size.w;
    const w = (l: number) => (WIDTHS[l] / TOTAL) * size.w;
    for (const l of LANES) {
      c.fillStyle = l === 0 ? '#1f1418' : l % 2 === 0 ? '#121a2c' : '#161c28';
      c.fillRect(x(l), 0, w(l) - 1, size.h);
    }
    const [low, high] = [at - (size.h * CURSOR) / zoom, at + (size.h * (1 - CURSOR)) / zoom];
    c.font = '12px sans-serif';
    bars.forEach((b, i) => {
      const next = bars[i + 1] ?? b + 4;
      if (next < low || b > high) return;
      for (let k = 1; b + (k * 4) / snap < next - 1e-4; k++) {
        const t = b + (k * 4) / snap;
        c.fillStyle = Math.abs((t - b) % 1) < 1e-4 ? '#475569' : '#263044';
        c.fillRect(0, yOf(t), size.w, 1);
      }
      c.fillStyle = '#e2e8f0';
      c.fillRect(0, yOf(b), size.w, 2);
      c.fillText(String(i), 4, yOf(b) - 4);
    });
    const draw = (n: EditNote, alpha = 1) => {
      if ((n.end ?? n.t) < low || n.t > high) return;
      c.globalAlpha = alpha;
      c.fillStyle = close.has(n.t.toFixed(4)) ? '#f97316' : n.l === 0 ? '#ef4444' : n.l % 2 === 0 ? '#3b82f6' : '#f1f5f9';
      const top = yOf(n.end ?? n.t) - NOTE_H;
      if (n.end !== undefined) {
        c.globalAlpha = alpha * 0.55;
        c.fillRect(x(n.l) + 4, top, w(n.l) - 9, yOf(n.t) - top);
        c.globalAlpha = alpha;
        c.fillRect(x(n.l) + 1, top, w(n.l) - 3, NOTE_H);
      }
      c.fillRect(x(n.l) + 1, yOf(n.t) - NOTE_H, w(n.l) - 3, NOTE_H);
      c.globalAlpha = 1;
    };
    notes.forEach((n) => draw(n));
    if (ghost) draw(ghost, 0.6);
    if (open) draw({ l: open.l, t: open.t, end: Math.max(at, open.t + 0.05) }, 0.5);
    c.fillStyle = '#f59e0b';
    c.fillRect(0, yOf(at) - 1, size.w, 2);
  });

  const onDown = (e: PointerEvent<HTMLCanvasElement>) => {
    const p = place(e);
    const hit = noteAt(notes, p.l, p.t, 10 / zoom);
    if (e.button === 2) return hit && change(removeNote(notes, hit));
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { note: hit ?? null, l: p.l, t: snapTo(p.t, snap, bars), moved: false };
  };
  const dragged = (e: PointerEvent): EditNote | null => {
    const d = drag.current;
    if (!d) return null;
    const p = place(e);
    const t = snapTo(p.t, snap, bars);
    if (d.note) {
      const by = t - d.t;
      const from = Math.max(0, d.note.t + by);
      return { l: p.l, t: from, ...(d.note.end === undefined ? {} : { end: from + d.note.end - d.note.t }) };
    }
    return t > d.t ? { l: d.l, t: d.t, end: t } : { l: d.l, t: d.t };
  };
  const onMove = (e: PointerEvent) => {
    const d = drag.current;
    const next = dragged(e);
    if (!d || !next) return;
    if (next.l !== (d.note?.l ?? d.l) || next.t !== (d.note?.t ?? d.t) || (!d.note && next.end !== undefined)) d.moved = true;
    setGhost(d.moved ? next : null);
  };
  const onUp = (e: PointerEvent) => {
    const d = drag.current;
    const next = dragged(e);
    drag.current = null;
    setGhost(null);
    if (!d || !next) return;
    if (d.note) return change(d.moved ? putNote(removeNote(notes, d.note), next) : removeNote(notes, d.note));
    change(putNote(notes, next));
  };

  // コントローラー。皿でカーソル、鍵盤でその鍵に置く・消す
  const pad: MenuHandler = {
    turn: (by) => (onButtons ? turnFocus(by) : step(-by)),
    key: (l) => (onButtons ? pressFocus(l, () => setOnButtons(false)) : press(l)),
    extra: (button) => (button === 'e3' ? void test() : setOnButtons(!onButtons)),
  };
  const padRef = useRef(pad);
  useEffect(() => {
    padRef.current = pad;
  });
  useEffect(() => takeMenu({ turn: (by) => padRef.current.turn(by), key: (l) => padRef.current.key(l), extra: (b) => padRef.current.extra!(b) }), []);
  const onKey = (e: KeyPress) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    if (e.code === 'Enter' && e.target instanceof HTMLButtonElement) return;
    const act = ((): (() => unknown) | null => {
      if (e.ctrlKey || e.metaKey) return ({ KeyZ: e.shiftKey ? redo : undo, KeyY: redo, KeyC: () => setCopy(copyRange(notes, ...range)), KeyV: () => copy && change(pasteAt(notes, copy, range[0])), KeyS: save } as Record<string, () => unknown>)[e.code] ?? null;
      const digit = /^(?:Digit|Numpad)([0-7])$/.exec(e.code);
      if (digit) return () => press(Number(digit[1]));
      return ({ ArrowUp: () => step(1), ArrowDown: () => step(-1), ArrowRight: nextBar, ArrowLeft: lastBar, PageUp: nextBar, PageDown: lastBar,
        // 譜面では鍵盤の代わりにしない
        Enter: () => undefined, Escape: () => setOnButtons(false), Backspace: () => undefined, Home: () => moveTo(0), KeyL: () => setLong(!long), Space: test } as Record<string, () => unknown>)[e.code] ?? null;
    })();
    if (!act) return;
    e.preventDefault();
    act();
  };
  const keyRef = useRef(onKey);
  useEffect(() => {
    keyRef.current = onKey;
  });
  useEffect(() => input.listenKeys({ first: true, down: (e) => keyRef.current(e) }), []);

  const seconds = Math.max(1, (msAt(notes.at(-1)?.t ?? 0) - msAt(notes[0]?.t ?? 0)) / 1000);
  return (
    <div className="panel editor">
      <div className="editor-stage">
        <canvas
          ref={canvasRef}
          aria-label="譜面"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={(e) => (e.ctrlKey ? setZoom(Math.max(20, Math.min(400, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))) : step(e.deltaY < 0 ? 1 : -1))}
        />
      </div>
      <div className="editor-side" data-pad-scope={onButtons || undefined}>
        <div className="bms-tools">
          <button className="btn btn-sm" onClick={() => {
            if (!draft.saved && draft.undo.length > 0 && sure !== 'close') return setSure('close');
            kept = null;
            setDraft(null);
            onClose();
          }}>{sure === 'close' ? '保存していません。もう一度押すと捨てます' : '← 曲を選び直す'}</button>
          <strong>元の曲: {base.title}</strong>
        </div>
        <label className="editor-field">曲名 <input className="text-input" value={title} maxLength={120} onChange={(e) => update({ title: e.target.value, saved: false })} /></label>
        <label className="editor-field">難易度 <input className="text-input" value={level} maxLength={8} onChange={(e) => update({ level: e.target.value, saved: false })} /></label>
        <div className="inline-row">
          <button className="btn btn-primary" onClick={() => void test()}>{at <= 0 ? '先頭から試しに遊ぶ' : `${barIndex} 小節から試しに遊ぶ`}（Space）</button>
          <button className="btn btn-primary" onClick={() => void save()}>{draft.saved ? '保存してあります' : '保存する（Ctrl+S）'}</button>
          <button className="btn" onClick={() => void exportFile()}>BMS ファイルに書き出す</button>
        </div>
        {message && <div className={message.bad ? 'error-text' : 'panel-sub'} role={message.bad ? 'alert' : 'status'}>{message.text}</div>}
        <div className="inline-row" role="group" aria-label="置く間隔">
          間隔 {SNAPS.map((s) => <button key={s} className={`pill ${s === snap ? 'active' : ''}`} aria-pressed={s === snap} onClick={() => setSnap(s)}>{s}分</button>)}
        </div>
        <div className="inline-row">
          <button className={`pill ${long ? '' : 'active'}`} aria-pressed={!long} onClick={() => { setLong(false); setOpen(null); }}>単発</button>
          <button className={`pill ${long ? 'active' : ''}`} aria-pressed={long} onClick={() => setLong(true)}>ロング（始点と終点で同じ鍵）</button>
          <button className="btn btn-sm" disabled={draft.undo.length === 0} onClick={undo}>元に戻す</button>
          <button className="btn btn-sm" disabled={draft.redo.length === 0} onClick={redo}>やり直す</button>
        </div>
        <div className="inline-row">
          {barIndex} 小節
          <button className="btn btn-sm" onClick={() => setCopy(copyRange(notes, ...range))}>写す</button>
          <button className="btn btn-sm" disabled={!copy} onClick={() => copy && change(pasteAt(notes, copy, range[0]))}>貼る</button>
          <button className="btn btn-sm" onClick={() => change(mirrorRange(notes, ...range))}>左右を反転</button>
          <button className="btn btn-sm" onClick={() => change(clearRange(notes, ...range))}>消す</button>
        </div>
        <div className="inline-row">
          <button className="btn btn-sm" onClick={() => change([])}>全部のノーツを消す</button>
          <button className="btn btn-sm" onClick={() => change(notesOf(parsed))}>元の譜面に戻す</button>
          {draft.editId && <button className="btn btn-sm btn-danger" onClick={() => {
            if (sure !== 'delete') return setSure('delete');
            void removeEdit(draft.editId!).then(() => {
              kept = null;
              onClose();
            });
          }}>{sure === 'delete' ? 'もう一度押すと削除します' : 'この譜面を削除する'}</button>}
        </div>
        <label className="editor-field">位置 <input type="range" min={0} max={end} step={4} value={Math.min(end, at)} onChange={(e) => moveTo(Number(e.target.value))} /></label>
        <p>{notes.length} ノーツ、平均 {(notes.length / seconds).toFixed(1)} 打／秒{close.size > 0 && <span className="error-text">　同じ鍵が近すぎる所が {close.size} か所あります（橙色）</span>}</p>
        <p className="panel-sub">
          マウス: 左クリックで置く・消す、上へ引いてロング、ノーツを引いて動かす、右クリックで消す、ホイールで移動、Ctrl＋ホイールで拡大。
          キーボード: ↑↓ で移動、1〜7 で鍵盤、0 で皿、L でロング、Ctrl+C・V で小節を写す。
          コントローラー: 皿で移動、1〜7鍵でその鍵に置く・消す、再生ボタン（E3）で試しに遊ぶ、E4 で右のボタンと譜面を行き来する。皿のノーツは、キーボードかマウスで置きます。
        </p>
        <p className="panel-sub">音は元の曲のものを使います。置いたノーツは、同じ時刻の元のキー音を鳴らし、余ったキー音は自動で鳴ります。作った譜面は、この端末の中だけに保存します。書き出したファイルは、元の曲のフォルダに入れると、ほかの BMS プレイヤーでも鳴ります。</p>
      </div>
    </div>
  );
}
