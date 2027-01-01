import { createContext, useContext, useMemo, useState, useSyncExternalStore } from 'react';
import type { RunRecord } from '../engine/runTypes';
import type { ReactNode } from 'react';
import { RULERS } from '../engine/ability/domains';
import type { Domain } from '../engine/ability/domains';
import { SLOT_LABELS, SURPRISE_LABELS, describeTrait } from '../engine/ability/folders';
import type { FolderItem, FolderOptions, SurpriseItem, SurpriseKind } from '../engine/ability/folders';
import { BMS_OPTION_LABELS } from '../engine/bms/bmsPlay';
import type { BmsRadarAxis } from '../engine/bms/bmsRadar';
import { storageKey } from '../engine/identity';
import { randomSeed } from '../engine/prng';
import type { ChartData, CountermeasureLaunchSpec } from '../engine/types';
import { bmsSongs } from '../bmsSongs';
import { fetchEntry, fetchMark, keyOf, ownedEntry, tableFetches } from '../tableSongs';
import { chartOfSong } from './BmsSelectView';
import { useBmsTables } from './BmsTablePanel';
import { DomainContext, useAbility } from '../useAbility';
import { useLibraryStatus } from '../useBmsLibrary';
import { AbilityPanel } from './AbilityPanel';
import { FolderPick } from './SongFolderList';
import { requestLibrary } from '../engine/bms/library';
import { BmsPlayImport } from './BmsPlayImport';
import { IidxImport } from './IidxImport';
import { WeakPractice } from './WeakPractice';
import { storage } from '../platform/storage';

const FOLDERS = [
  { id: 'fifty', label: 'リコメンド50選', note: '今遊んだら、ランプを更新できる見込みが 45〜85% の譜面' },
  { id: 'recover', label: '下埋め・回収', note: '今なら 85% より高い見込みで取れるのに、90日以上そのままの譜面' },
  { id: 'surprise', label: '逆リコメンド', note: '実績と予測の差が大きい譜面。武器と弱点の手がかり' },
  { id: 'ability', label: '地力と得意・不得意', note: 'プレイ記録から推定した、今の実力' },
  { id: 'trait', label: '傾向別ランダム', note: '届く難しさに絞ってから、傾向の濃い譜面を 20 譜面くじ引き' },
] as const;
type FolderId = (typeof FOLDERS)[number]['id'];

const percent = (p: number): string => `${Math.round(p * 100)}%`;

const PlayContext = createContext<((chart: ChartData) => void) | null>(null);

/** 選曲と同じように、そのまま遊ぶ。持っていなければ、難易度表のリンクから取得してから始まる */
function PlayPick({ md5, sha256, title }: { md5: string; sha256: string; title: string }) {
  const play = useContext(PlayContext);
  const { tables } = useBmsTables();
  const owned = useSyncExternalStore(bmsSongs.subscribe, bmsSongs.get);
  const fetches = useSyncExternalStore(tableFetches.subscribe, tableFetches.get);
  const [problem, setProblem] = useState<string | null>(null);
  const entry = useMemo(() => tables.flatMap((t) => t.entries).find((e) => (md5 !== '' && e.md5 === md5) || (sha256 !== '' && e.sha256 === sha256)), [tables, md5, sha256]);
  const song = owned.get(md5) ?? (entry && ownedEntry(entry, owned));
  if (!play || (!song && !entry)) return null;
  const start = async () => {
    setProblem(null);
    try {
      play(await chartOfSong(song ?? (await fetchEntry(entry!))));
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
    }
  };
  const mark = entry && fetchMark(fetches.get(keyOf(entry)));
  return (
    <div className="folder-play">
      <button className="btn btn-sm btn-primary" aria-label={`${title} を遊ぶ`} onClick={() => void start()}>{song ? '遊ぶ' : '取得して遊ぶ'}</button>
      {!song && mark && <span className="panel-sub">{mark}</span>}
      {problem && <span className="error-text">{problem}</span>}
    </div>
  );
}

function ItemRow({ item, extra }: { item: FolderItem; extra?: ReactNode }) {
  const { chart } = item;
  const domain = useContext(DomainContext);
  return (
    <li className="folder-row">
      <span className="bms-level">{chart.features.levelLabel ?? `≒${RULERS[domain].label(chart.features.difficulty)}`}</span>
      <div className="folder-main">
        <span>
          <strong>{chart.title}</strong> <span className="panel-sub">{chart.artist}</span>
        </span>
        <span className="folder-why">{item.why}</span>
        {item.traits.length > 0 && <span className="folder-why">{item.traits.map((t) => describeTrait(t, chart, domain)).join(' ／ ')}</span>}
        {extra}
      </div>
      <PlayPick md5={chart.md5} sha256={chart.sha256} title={chart.title} />
      <div className="folder-chance">
        <span className="panel-sub">{chart.best === item.lamp ? `${item.lamp} 達成済み` : `${chart.best} → ${item.lamp}`}</span>
        <strong>{percent(item.chance)}</strong>
      </div>
    </li>
  );
}

function Items({ items, empty }: { items: readonly FolderItem[]; empty: string }) {
  if (items.length === 0) return <p className="panel-sub">{empty}</p>;
  const slots = [...new Set(items.map((i) => i.slot))];
  return slots.map((slot) => {
    const group = items.filter((i) => i.slot === slot);
    return (
      <section key={slot ?? 'all'}>
        {slot && <h3 className="folder-heading">{SLOT_LABELS[slot]}（{group.length}）</h3>}
        <ul className="folder-list">{group.map((i) => <ItemRow key={i.chart.key} item={i} />)}</ul>
      </section>
    );
  });
}

const SURPRISE_NOTES: Record<SurpriseKind, string> = {
  weapon: '総合の地力だけなら取れないはずだが、得意な傾向のおかげで取れている譜面',
  over: '得意・不得意を含めても、取れていることが予想外の譜面',
  slip: '高い見込みなのに、最近の挑戦で取れていない譜面',
};

function SurpriseList({ groups }: { groups: Record<SurpriseKind, SurpriseItem[]> }) {
  const isBms = useContext(DomainContext) === 'bms';
  return (Object.keys(SURPRISE_LABELS) as SurpriseKind[]).map((kind) => (
    <section key={kind}>
      <h3 className="folder-heading">{SURPRISE_LABELS[kind]}（{groups[kind].length}）</h3>
      <p className="panel-sub">{SURPRISE_NOTES[kind]}</p>
      <ul className="folder-list">
        {groups[kind].map((i) => (
          <ItemRow
            key={i.chart.key}
            item={i}
            extra={
              <span className="panel-sub">
                総合だけ {percent(i.overallChance)} ／ 傾向込み {percent(i.chance)} {isBms && ` ／ 最後のオプション ${i.option ? BMS_OPTION_LABELS[i.option] : '不明'}`} ／ 最小BP {i.bp ?? '不明'}
              </span>
            }
          />
        ))}
      </ul>
    </section>
  ));
}

function Answered<T>({ answer, children }: { answer: { data: T | null; busy: boolean; error: string | null }; children: (data: T) => ReactNode }) {
  if (answer.error) return <div className="error-text" role="alert">{answer.error}</div>;
  if (answer.data === null) return <p className="panel-sub" role="status">計算中…</p>;
  return <div style={{ opacity: answer.busy ? 0.5 : 1 }}>{children(answer.data)}</div>;
}

const EMPTY = '条件に合う譜面がありません。';

function PlainFolder({ query, pool }: { query: 'fifty' | 'recover'; pool: FolderOptions }) {
  return <Answered answer={useAbility(query, pool)}>{(items) => <Items items={items} empty={EMPTY} />}</Answered>;
}

function SurpriseFolder() {
  return <Answered answer={useAbility('surprise', null)}>{(groups) => <SurpriseList groups={groups} />}</Answered>;
}

type OnLaunchSpec = (spec: CountermeasureLaunchSpec) => void;

function AbilityFolder({ runs, onLaunchSpec }: { runs: readonly RunRecord[]; onLaunchSpec: OnLaunchSpec }) {
  const weak = useAbility('weakPoints', null);
  return (
    <>
      <Answered answer={useAbility('diagnosis', null)}>{(d) => <AbilityPanel diagnosis={d} />}</Answered>
      <Answered answer={weak}>{(points) => <WeakPractice points={points} runs={runs} onLaunchSpec={onLaunchSpec} />}</Answered>
    </>
  );
}

function TraitFolder({ pool }: { pool: FolderOptions }) {
  const { axes, axisLabels } = RULERS[useContext(DomainContext)];
  const [axis, setAxis] = useState<BmsRadarAxis>(axes.includes('jack') ? 'jack' : 'SCRATCH');
  const [seed, setSeed] = useState(randomSeed);
  const [skipRecent, setSkipRecent] = useState(true);
  const [preferUnplayed, setPreferUnplayed] = useState(false);
  const answer = useAbility('trait', { axis, seed, skipRecent, preferUnplayed, ...pool });
  return (
    <>
      <div className="bms-levels" role="group" aria-label="傾向">
        {axes.map((a) => (
          <button key={a} className={`pill ${a === axis ? 'active' : ''}`} aria-pressed={a === axis} onClick={() => setAxis(a)}>
            {axisLabels[a]}
          </button>
        ))}
      </div>
      <div className="bms-tools">
        <button className="btn btn-sm btn-primary" onClick={() => setSeed(randomSeed())}>引き直す</button>
        <label className="panel-sub">
          <input type="checkbox" checked={skipRecent} onChange={(e) => setSkipRecent(e.target.checked)} /> 2週間以内に遊んだ譜面を外す
        </label>
        <label className="panel-sub">
          <input type="checkbox" checked={preferUnplayed} onChange={(e) => setPreferUnplayed(e.target.checked)} /> 遊んでいない譜面を先に
        </label>
      </div>
      <Answered answer={answer}>{(items) => <Items items={items} empty={EMPTY} />}</Answered>
    </>
  );
}

const DOMAIN_KEY = storageKey('recommend-domain');
const DOMAINS: { id: Domain; label: string }[] = [{ id: 'bms', label: 'BMS' }, { id: 'iidx', label: 'IIDX（スコアデータ）' }];

/** BMS と IIDX は、記録も難しさのものさしも別々に扱う */
export function RecommendView({ runs, onLaunchSpec, onPlayBms }: { runs: readonly RunRecord[]; onLaunchSpec: OnLaunchSpec; onPlayBms: (chart: ChartData) => void }) {
  const [domain, setDomain] = useState<Domain>(() => (storage.getItem(DOMAIN_KEY) === 'iidx' ? 'iidx' : 'bms'));
  return (
    <DomainContext value={domain}>
    <PlayContext value={domain === 'bms' ? onPlayBms : null}>
      <div className="mode-pills" role="group" aria-label="どちらの記録で見るか">
        {DOMAINS.map((d) => (
          <button
            key={d.id}
            className={`pill ${d.id === domain ? 'active' : ''}`}
            aria-pressed={d.id === domain}
            onClick={() => {
              setDomain(d.id);
              try {
                storage.setItem(DOMAIN_KEY, d.id);
              } catch {
                // 保存できなくても、開いている間は使える
              }
            }}
          >
            {d.label}
          </button>
        ))}
      </div>
      <Recommend key={domain} domain={domain} runs={runs} onLaunchSpec={onLaunchSpec} />
    </PlayContext>
    </DomainContext>
  );
}

function Recommend({ domain, onLaunchSpec, runs }: { runs: readonly RunRecord[]; domain: Domain; onLaunchSpec: OnLaunchSpec }) {
  const isBms = domain === 'bms';
  const [folder, setFolder] = useState<FolderId>('fifty');
  const [includeMissing, setIncludeMissing] = useState(false);
  const [minLevel, setMinLevel] = useState<number | null>(null);
  const pool: FolderOptions = isBms ? { includeMissing } : minLevel === null ? {} : { minLevel };
  const status = useLibraryStatus();
  const { data: counts } = useAbility('summary', null);

  return (
    <div className="panel">
      <div className="panel-header">
        <span>リコメンド</span>
        {counts && (
          <span className="panel-sub">
            候補 {counts.charts} 譜面（{isBms ? `手元 ${counts.owned}・解析済み` : 'レーダー値あり'} {counts.analyzed}）／遊んだ {counts.played} 譜面
          </span>
        )}
      </div>
      {isBms && counts && counts.played === 0 && (
        <p className="hint-text">プレイ記録を取り込むと、あなたの地力に合わせて選びます。今は、記録がないときの見込みで並べています。</p>
      )}
      {isBms && counts && counts.analyzed === 0 && (
        <p className="hint-text">BMS フォルダを解析すると、得意・不得意も使って選びます。今は、難易度表のレベルだけで選んでいます。</p>
      )}
      {isBms ? <BmsPlayImport /> : <IidxImport analyzed={counts?.analyzed ?? 0} />}
      {isBms && <div className="bms-tools">
        <FolderPick look="btn-sm btn-primary" label="BMS フォルダを解析する" onPick={(files) => void requestLibrary('scan', files)} />
        <label className="panel-sub">
          <input type="checkbox" checked={includeMissing} onChange={(e) => setIncludeMissing(e.target.checked)} /> 手元にない譜面も出す
        </label>
        {status.progress && <span className="panel-sub" role="status">処理中… {status.progress.done} / {status.progress.total}</span>}
      </div>}
      <div className="mode-pills" role="group" aria-label="フォルダ">
        {FOLDERS.map((f) => (
          <button key={f.id} className={`pill ${f.id === folder ? 'active' : ''}`} aria-pressed={f.id === folder} onClick={() => setFolder(f.id)}>
            {f.label}
          </button>
        ))}
      </div>
      <p className="panel-sub">{FOLDERS.find((f) => f.id === folder)!.note}</p>
      {!isBms && (folder === 'fifty' || folder === 'recover' || folder === 'trait') && (
        <label className="panel-sub">
          対象のレベル{' '}
          <select value={minLevel ?? ''} onChange={(e) => setMinLevel(e.target.value === '' ? null : Number(e.target.value))}>
            <option value="">自動{counts && `（☆${counts.minLevel} 以上）`}</option>
            {Array.from({ length: 12 }, (_, i) => 12 - i).map((l) => <option key={l} value={l}>☆{l} 以上</option>)}
          </select>
        </label>
      )}
      {folder === 'surprise' && <SurpriseFolder />}
      {folder === 'ability' && <AbilityFolder runs={runs} onLaunchSpec={onLaunchSpec} />}
      {folder === 'trait' && <TraitFolder pool={pool} />}
      {(folder === 'fifty' || folder === 'recover') && <PlainFolder key={folder} query={folder} pool={pool} />}
    </div>
  );
}
