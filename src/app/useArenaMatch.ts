import type { Dispatch, RefObject, SetStateAction } from 'react';
import { useEffect, useRef } from 'react';
import type { TournamentAttempt } from '../components/TournamentView';
import type { ArenaClient } from '../engine/arena/client';
import { PROGRESS_MS } from '../engine/arena/protocol';
import type { RoomView } from '../engine/arena/protocol';
import { computeChartHash } from '../engine/chartHash';
import type { TraitTag } from '../engine/chartTraits';
import type { PlaySession } from '../engine/playSession';
import type { RunBundle } from '../engine/runTypes';
import { stageOf } from '../engine/versus/clearRates';
import type { ChartData, GeneratorConfig, PlayResultPayload, PlaySettings } from '../engine/types';
import type { LiveMatch } from './playActions';

interface ArenaMatchInput {
  matchRef: RefObject<LiveMatch | null>;
  retireMatch: () => void;
  arenaClient: ArenaClient;
  room: RoomView | null;
  myId: string;
  pausePlayback: () => void;
  borrowSetup: () => void;
  setAttempt: Dispatch<SetStateAction<TournamentAttempt | null>>;
  setMatchNotice: Dispatch<SetStateAction<string | null>>;
  setPlayResult: Dispatch<SetStateAction<PlayResultPayload | null>>;
  setShowCalibrationModal: Dispatch<SetStateAction<boolean>>;
  setLoopStartMeasure: Dispatch<SetStateAction<number | null>>;
  setLoopEndMeasure: Dispatch<SetStateAction<number | null>>;
  setTargetTags: Dispatch<SetStateAction<TraitTag[]>>;
  setSelectedPresetId: Dispatch<SetStateAction<string>>;
  setGenConfig: (next: GeneratorConfig | ((prev: GeneratorConfig) => GeneratorConfig)) => void;
  setBmsChart: Dispatch<SetStateAction<ChartData | null>>;
  setSettings: Dispatch<SetStateAction<PlaySettings>>;
  setView: Dispatch<SetStateAction<'home' | 'play'>>;
  session: PlaySession;
  chart: ChartData;
  startPlayback: (delayMs?: number) => void;
  finishMatchRef: RefObject<(bundle: RunBundle) => void>;
}

/** 対戦の始まりから終わりまで。部屋の譜面と設定に切り替え、合図の時刻に始める */
export function useArenaMatch({
  matchRef,
  retireMatch,
  arenaClient,
  room,
  myId,
  pausePlayback,
  borrowSetup,
  setAttempt,
  setMatchNotice,
  setPlayResult,
  setShowCalibrationModal,
  setLoopStartMeasure,
  setLoopEndMeasure,
  setTargetTags,
  setSelectedPresetId,
  setGenConfig,
  setBmsChart,
  setSettings,
  setView,
  session,
  chart,
  startPlayback,
  finishMatchRef,
}: ArenaMatchInput) {
  const finishMatch = (bundle: RunBundle) => {
    const match = matchRef.current;
    if (!match?.started) return;
    if (bundle.record.outcome !== 'full' || bundle.record.chartHash !== match.chartHash) return retireMatch();
    matchRef.current = null;
    arenaClient.result(bundle);
  };

  const startAt = room?.phase === 'playing' ? room.startAt : null;
  const enterMatch = () => {
    const spec = room?.chart;
    const me = room?.players.find((p) => p.id === myId);
    const base = arenaClient.baseChart();
    if (!spec || !base || me?.state !== 'playing' || !me.chartHash || !me.options) return;
    const { chartHash, options } = me;
    matchRef.current = null;
    pausePlayback();
    borrowSetup();
    setAttempt(null);
    setMatchNotice(null);
    matchRef.current = { chartHash, started: false };
    setPlayResult(null);
    setShowCalibrationModal(false);
    setLoopStartMeasure(null);
    setLoopEndMeasure(null);
    setTargetTags([]);
    setSelectedPresetId('');
    if (spec.source.kind === 'generated') setGenConfig(structuredClone(spec.source.config));
    else setBmsChart(base);
    setSettings((s) => ({
      ...s,
      ...options,
      placementSeed: spec.placementSeed,
      judgeTiming: spec.judgeTiming,
      playbackRate: 1,
      judgeEnabled: true,
      autoStepUpEnabled: false,
    }));
    setView('play');
  };
  const enterMatchRef = useRef(enterMatch);
  useEffect(() => {
    session.listenInput(({ lane, kind, chartMs }) => {
      if (matchRef.current?.started) arenaClient.input(lane, kind === 'press', chartMs);
    });
  }, [session, arenaClient, matchRef]);
  const beginMatch = () => {
    const match = matchRef.current;
    if (!match || match.started || computeChartHash(chart) !== match.chartHash) return;
    match.started = true;
    startPlayback(Math.max(0, arenaClient.msUntilStart()));
  };
  const beginMatchRef = useRef(beginMatch);

  // 下の2つより先に、毎回の描画の最新の中身へ入れ替える
  useEffect(() => {
    finishMatchRef.current = finishMatch;
    enterMatchRef.current = enterMatch;
    beginMatchRef.current = beginMatch;
  });
  useEffect(() => {
    if (startAt === null) matchRef.current = null;
    else enterMatchRef.current();
  }, [startAt, matchRef]);

  useEffect(() => beginMatchRef.current(), [chart]);

  useEffect(() => {
    if (startAt === null) return;
    const id = setInterval(() => {
      if (!matchRef.current?.started) return;
      const s = session.judge.getSnapshot();
      arenaClient.progress({ exScore: s.exScore, judged: s.judgedCount, combo: s.combo, bp: s.counts.BAD + s.counts.POOR, gaugeType: s.gaugeType, gauge: s.gauge, dead: s.gaugeDeadAtMs !== null, stage: stageOf(s, true) });
    }, PROGRESS_MS);
    return () => clearInterval(id);
  }, [arenaClient, session, startAt, matchRef]);

  return { startAt };
}
