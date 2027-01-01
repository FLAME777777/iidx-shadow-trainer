import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { clearBlack, neededIds, shownAt } from '../../engine/bms/mediaPlan';
import { isVideoName } from '../../engine/bms/soundFiles';
import type { PlaySettings } from '../../engine/types';
import { mediaOf, urlOf } from '../../songMedia';
import type { SongMedia } from '../../songMedia';
import { SongArt } from '../SongArt';

/** 先に読んでおく長さと枚数、手元に置く絵の合計 */
const AHEAD_MS = 4000;
const AHEAD_MOST = 24;
const KEEP_BYTES = 256 * 1024 * 1024;
/** 映像が音とこれ以上ずれたら、合わせ直す */
const DRIFT_SEC = 0.15;

interface PlayMediaProps {
  md5: string | null;
  bga: PlaySettings['bga'];
  /** 今の譜面時刻と、流れているか・速さ */
  nowMs: () => number;
  isPlaying: () => { playing: boolean; rate: number };
  /** 映像も絵もないときに出すもの */
  children?: ReactNode;
}

/** 曲に付いている映像（docs/specs/media.md）。動くものがなければ絵、絵もなければ中身を出す */
export function PlayMedia({ md5, bga, nowMs, isPlaying, children }: PlayMediaProps) {
  const [media, setMedia] = useState<SongMedia | null>(null);
  const [moving, setMoving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const live = useRef({ nowMs, isPlaying });
  useEffect(() => {
    live.current = { nowMs, isPlaying };
  });
  useEffect(() => {
    if (!md5 || bga === 'off') return;
    let alive = true;
    void mediaOf(md5).then((m) => alive && setMedia(m));
    return () => {
      alive = false;
    };
  }, [md5, bga]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const video = videoRef.current;
    if (!media || !canvas || !video) return;
    const events = media.events.filter((e) => {
      const file = media.files.get(e.id);
      return file && (bga === 'all' || !isVideoName(file.name));
    });
    if (events.length === 0) return;
    const ctx = canvas.getContext('2d')!;
    const overIds = new Set(events.filter((e) => e.over).map((e) => e.id));
    /** null は、読めなかったもの */
    const images = new Map<string, ImageBitmap | null>();
    const videos = new Map<string, { url: string; free: () => void } | null>();
    let alive = true;
    let loading = false;
    let drawn = '';
    let playingId = '';
    const sizeOf = (b: ImageBitmap | null) => (b ? b.width * b.height * 4 : 0);

    const load = async (id: string): Promise<void> => {
      const file = media.files.get(id)!;
      if (isVideoName(file.name)) {
        const made = await urlOf(file, true).catch(() => null);
        if (alive) videos.set(id, made);
        else made?.free();
        return;
      }
      let bitmap = await file.arrayBuffer().then((b) => createImageBitmap(new Blob([b]))).catch(() => null);
      if (bitmap && overIds.has(id)) {
        const work = new OffscreenCanvas(bitmap.width, bitmap.height);
        const c = work.getContext('2d')!;
        c.drawImage(bitmap, 0, 0);
        const px = c.getImageData(0, 0, work.width, work.height);
        clearBlack(px.data);
        c.putImageData(px, 0, 0);
        bitmap.close();
        bitmap = work.transferToImageBitmap();
      }
      if (alive) images.set(id, bitmap);
      else bitmap?.close();
    };
    /** 足りないものを1つずつ読み、多すぎれば、しばらく使わないものから捨てる */
    const fill = async (): Promise<void> => {
      if (loading) return;
      loading = true;
      const needed = neededIds(events, live.current.nowMs(), AHEAD_MS, AHEAD_MOST);
      const missing = needed.find((id) => !images.has(id) && !videos.has(id));
      if (missing) await load(missing);
      let total = [...images.values()].reduce((sum, b) => sum + sizeOf(b), 0);
      for (const [id, b] of images) {
        if (total <= KEEP_BYTES) break;
        if (!b || needed.includes(id)) continue;
        total -= sizeOf(b);
        b.close();
        images.delete(id);
      }
      loading = false;
      if (missing && alive) void fill();
    };
    const timer = window.setInterval(() => void fill(), 250);
    void fill();

    const showVideo = (id: string, startMs: number, ms: number): void => {
      const src = videos.get(id);
      if (!src) return;
      const { playing, rate } = live.current.isPlaying();
      if (playingId !== id) {
        playingId = id;
        video.src = src.url;
        setMoving(true);
      }
      if (video.playbackRate !== rate) video.playbackRate = rate;
      const at = Math.max(0, (ms - startMs) / 1000);
      const over = Number.isFinite(video.duration) && at >= video.duration;
      if (!video.seeking && !over && Math.abs(video.currentTime - at) > DRIFT_SEC) video.currentTime = at;
      if (playing && !over && video.paused) void video.play().catch(() => undefined);
      else if ((!playing || over) && !video.paused) video.pause();
    };
    let raf = 0;
    const frame = () => {
      raf = requestAnimationFrame(frame);
      const ms = live.current.nowMs();
      const base = shownAt(events, ms, false);
      const over = shownAt(events, ms, true);
      const isVideo = base !== null && isVideoName(media.files.get(base.id)!.name);
      if (isVideo) showVideo(base.id, base.timeMs, ms);
      else if (playingId) {
        playingId = '';
        video.pause();
      }
      const under = base && !isVideo ? images.get(base.id) : undefined;
      const top = over ? images.get(over.id) : undefined;
      // 読み終わるまでは、前の絵のまま
      if ((base && !isVideo && under === undefined) || (over && top === undefined)) return;
      const key = `${isVideo ? 'video' : (base?.id ?? '')}|${over?.id ?? ''}`;
      if (key === drawn) return;
      drawn = key;
      const size = under ?? top;
      if (size && (canvas.width !== size.width || canvas.height !== size.height)) [canvas.width, canvas.height] = [size.width, size.height];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (under) ctx.drawImage(under, 0, 0);
      if (top) ctx.drawImage(top, 0, 0, canvas.width, canvas.height);
      video.hidden = !isVideo;
      if (under || top) setMoving(true);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      alive = false;
      cancelAnimationFrame(raf);
      window.clearInterval(timer);
      video.pause();
      video.removeAttribute('src');
      images.forEach((b) => b?.close());
      videos.forEach((v) => v?.free());
    };
  }, [media, bga]);

  return (
    <div className={`play-media ${moving ? 'moving' : ''}`}>
      {!moving && children}
      {!moving && md5 && bga !== 'off' && <SongArt md5={md5} />}
      <video ref={videoRef} muted playsInline hidden />
      <canvas ref={canvasRef} width={1} height={1} />
    </div>
  );
}
