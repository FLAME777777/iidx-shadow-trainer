import type { SpeedPoint } from '../chartTraits';
import type { BpmSegment, ChartNote } from '../types';

/**
 * BMS の譜面と、音の番号を読む（7鍵のみ）。音のファイルそのものは扱わない。
 * 同じファイルなら必ず同じ結果になるように、#RANDOM は常に 1 とする。
 */

export interface ParsedBms {
  headers: Record<string, string>;
  notes: ChartNote[];
  speeds: SpeedPoint[];
  /** 拍と時刻の対応。STOP は、拍の進まない区間で表す */
  timeline: BpmSegment[];
  /** 小節線の拍の位置 */
  bars: number[];
  sound: BmsSoundMap;
  media: BmsMediaMap;
  warnings: string[];
}

/** どの音を、いつ・どのノーツで鳴らすか */
export interface BmsSoundMap {
  /** 音の番号から、書かれているファイル名へ */
  files: ReadonlyMap<string, string>;
  bgm: { timeMs: number; id: string }[];
  keys: ReadonlyMap<number, string>;
}

/** どの画像・映像を、いつ出すか */
export interface BmsMediaMap {
  files: ReadonlyMap<string, string>;
  /** over は、上に重ねるほう（07）。時刻の順に並ぶ */
  events: { timeMs: number; id: string; over: boolean }[];
}

const LANE: Record<string, number> = { '6': 0, '1': 1, '2': 2, '3': 3, '4': 4, '5': 5, '8': 6, '9': 7 };

export function decodeBms(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('shift_jis').decode(bytes);
  }
}

interface RowEvent {
  pos: number;
  order: number;
  kind: 'bpm' | 'scroll' | 'stop' | 'note' | 'ln';
  value: number;
  lane: number;
  id: string;
}

/**
 * BGM の時刻。ノーツの時刻の計算には混ぜない（足し算の区切りが変わると端数が動き、同じ譜面と見なせなくなる）。
 * STOP と同じ位置の音は、止まる前に鳴る。
 */
function timesOf(events: { pos: number; id: string }[], timeline: readonly BpmSegment[]): BmsSoundMap['bgm'] {
  let i = 0;
  return events
    .sort((a, b) => a.pos - b.pos)
    .map(({ pos, id }) => {
      while (i + 1 < timeline.length && timeline[i + 1].beat < pos) i++;
      return { id, timeMs: timeline[i].timeMs + ((pos - timeline[i].beat) * 60_000) / timeline[i].bpm };
    });
}

export function parseBms(text: string): ParsedBms {
  const headers: Record<string, string> = {};
  const defs: Record<string, number> = {};
  const lines: { measure: number; channel: string; data: string }[] = [];
  const wavs: [string, string][] = [];
  const bmps: [string, string][] = [];
  const warnings: string[] = [];
  const active: boolean[] = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line.startsWith('#')) continue;
    const flow = /^#(RANDOM|SETRANDOM|IF|ELSEIF|ELSE|ENDIF|ENDRANDOM)\b\s*(\d*)/i.exec(line);
    if (flow) {
      const word = flow[1].toUpperCase();
      if (word === 'RANDOM') warnings.push('#RANDOM は 1 として読みました');
      if (word === 'IF') active.push(flow[2] === '1');
      else if (word === 'ELSEIF' || word === 'ELSE') active[active.length - 1] = false;
      else if (word === 'ENDIF') active.pop();
      continue;
    }
    if (active.includes(false)) continue;
    const data = /^#(\d{3})([0-9A-Z]{2}):(.*)$/i.exec(line);
    if (data) {
      lines.push({ measure: Number(data[1]), channel: data[2].toUpperCase(), data: data[3].trim() });
      continue;
    }
    const def = /^#(BPM|EXBPM|STOP|SCROLL)([0-9A-Z]{2})\s+(\S+)/i.exec(line);
    if (def) {
      defs[`${def[1].toUpperCase().replace('EXBPM', 'BPM')}${def[2]}`] = Number(def[3]);
      continue;
    }
    const wav = /^#WAV([0-9A-Z]{2})\s+(.+)$/i.exec(line);
    if (wav) {
      wavs.push([wav[1], wav[2].trim()]);
      continue;
    }
    const bmp = /^#BMP([0-9A-Z]{2})\s+(.+)$/i.exec(line);
    if (bmp) {
      bmps.push([bmp[1], bmp[2].trim()]);
      continue;
    }
    const header = /^#([A-Z]+)\s+(.*)$/i.exec(line);
    if (header) headers[header[1].toUpperCase()] = header[2].trim();
  }

  const lastMeasure = lines.reduce((m, l) => Math.max(m, l.measure), 0);
  const lengths = new Array<number>(lastMeasure + 2).fill(1);
  for (const l of lines) if (l.channel === '02') lengths[l.measure] = Number(l.data) || 1;
  const starts = [0];
  for (let m = 0; m <= lastMeasure; m++) starts.push(starts[m] + lengths[m] * 4);

  // BMS の ID は通常大文字小文字を区別しない（#BASE 62 のときだけ区別する）
  const normalizeId = (id: string) => (headers.BASE === '62' ? id : id.toUpperCase());
  const lookup = (kind: string, id: string) =>
    defs[`${kind}${id}`] ?? defs[`${kind}${id.toUpperCase()}`] ?? defs[`${kind}${id.toLowerCase()}`];

  const events: RowEvent[] = [];
  const bgmAt: { pos: number; id: string }[] = [];
  const mediaAt = { base: [] as typeof bgmAt, over: [] as typeof bgmAt };
  for (const { measure, channel, data } of lines) {
    if (channel === '02') continue;
    if (/^[2-4][1-9]$|^6[1-9]$/.test(channel) && channel[0] !== '3' && channel[0] !== '4') {
      throw new Error('2P 側のノーツがあります（7鍵専用）');
    }
    const cells = Math.floor(data.length / 2);
    for (let i = 0; i < cells; i++) {
      const id = data.slice(i * 2, i * 2 + 2);
      if (id === '00') continue;
      const pos = starts[measure] + (i / cells) * lengths[measure] * 4;
      if (channel === '01') {
        bgmAt.push({ pos, id: normalizeId(id) });
        continue;
      }
      if (channel === '04' || channel === '07') {
        mediaAt[channel === '04' ? 'base' : 'over'].push({ pos, id: normalizeId(id) });
        continue;
      }
      const add = (order: number, kind: RowEvent['kind'], value: number, lane = -1) =>
        events.push({ pos, order, kind, value, lane, id: normalizeId(id) });
      if (channel === '03') add(0, 'bpm', parseInt(id, 16));
      else if (channel === '08') add(0, 'bpm', lookup('BPM', id) ?? Number.NaN);
      else if (channel === 'SC') add(1, 'scroll', lookup('SCROLL', id) ?? Number.NaN);
      else if (channel === '09') add(3, 'stop', lookup('STOP', id) ?? Number.NaN);
      else if (channel[0] === '1' && channel[1] in LANE) add(2, 'note', 0, LANE[channel[1]]);
      else if (channel[0] === '5' && channel[1] in LANE) add(2, 'ln', 0, LANE[channel[1]]);
    }
  }
  events.sort((a, b) => a.pos - b.pos || a.order - b.order);

  let bpm = Number(headers.BPM) || 130;
  let scroll = 1;
  let beat = 0;
  let timeMs = 0;
  const speeds: SpeedPoint[] = [{ timeMs: 0, speed: bpm }];
  const timeline: BpmSegment[] = [{ beat: 0, bpm, timeMs: 0 }];
  const mark = (stop?: true) => {
    const seg: BpmSegment = { beat, bpm, timeMs, ...(stop ? { stop } : {}) };
    const last = timeline[timeline.length - 1];
    // 同じ時刻の区間は、最後のものだけが効く
    if (last.timeMs === timeMs && last.beat === beat) timeline[timeline.length - 1] = seg;
    else timeline.push(seg);
  };
  const notes: ChartNote[] = [];
  const noteSounds: string[] = [];
  const openLn = new Map<number, ChartNote>();
  const lastByLane = new Map<number, ChartNote>();
  const lnObj = headers.LNOBJ ? normalizeId(headers.LNOBJ) : null;
  for (const e of events) {
    timeMs += ((e.pos - beat) * 60_000) / bpm;
    beat = e.pos;
    if (e.kind === 'note' || e.kind === 'ln') {
      const note: ChartNote = { id: 0, t: beat, timeMs, l: e.lane, type: 0 };
      if (e.kind === 'ln') {
        const head = openLn.get(e.lane);
        if (head) {
          Object.assign(head, { type: 1, end: beat, endTimeMs: timeMs });
          openLn.delete(e.lane);
          continue;
        }
        openLn.set(e.lane, note);
      } else if (e.id === lnObj) {
        const head = lastByLane.get(e.lane);
        if (head) Object.assign(head, { type: 1, end: beat, endTimeMs: timeMs });
        continue;
      }
      const previous = lastByLane.get(e.lane);
      if (previous && Math.abs(previous.timeMs - timeMs) < 0.01) {
        // 同じ位置の重複定義。叩けないので、音は BGM として鳴らす
        bgmAt.push({ pos: beat, id: e.id });
        continue;
      }
      lastByLane.set(e.lane, note);
      notes.push(note);
      noteSounds.push(e.id);
      continue;
    }
    if (!Number.isFinite(e.value)) {
      warnings.push(`${e.kind} の定義 ${e.id} がありません`);
      continue;
    }
    if (e.kind === 'stop') {
      const stopMs = ((e.value / 48) * 60_000) / bpm; // 192 = 4拍
      speeds.push({ timeMs, speed: bpm * scroll, stopMs });
      if (stopMs <= 0) continue;
      mark(true);
      timeMs += stopMs;
      mark();
    } else {
      if (e.kind === 'bpm' && e.value > 0) {
        bpm = e.value;
        mark();
      }
      if (e.kind === 'scroll') {
        scroll = e.value;
        warnings.push('#SCROLL は、再生の見た目には反映しません');
      }
      speeds.push({ timeMs, speed: bpm * scroll });
    }
  }
  if (notes.length > 0 && !notes.some((n) => n.l >= 6)) {
    throw new Error('6・7鍵を使っていません（5鍵の譜面とみなして対象外）');
  }
  if (openLn.size > 0) warnings.push(`終点のない LN が ${openLn.size} 本あります`);
  notes.forEach((n, i) => {
    n.id = i + 1;
  });
  const sound: BmsSoundMap = {
    files: new Map(wavs.map(([id, file]) => [normalizeId(id), file])),
    bgm: timesOf(bgmAt, timeline),
    keys: new Map(noteSounds.map((id, i) => [i + 1, id])),
  };
  const shown = (at: typeof bgmAt, over: boolean) => timesOf(at, timeline).map((e) => ({ ...e, over }));
  const media: BmsMediaMap = {
    files: new Map(bmps.map(([id, file]) => [normalizeId(id), file])),
    events: [...shown(mediaAt.base, false), ...shown(mediaAt.over, true)].sort((a, b) => a.timeMs - b.timeMs),
  };
  const lastBeat = notes.reduce((max, n) => Math.max(max, n.end ?? n.t), 0);
  return { headers, notes, speeds, timeline, bars: starts.filter((s) => s <= lastBeat + 4), sound, media, warnings: [...new Set(warnings)] };
}
