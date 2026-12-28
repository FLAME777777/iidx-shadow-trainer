import { RULERS } from '../engine/ability/domains';
import { ORIGINS } from '../engine/ability/observations';
import type { Origin } from '../engine/ability/observations';
import type { Domain } from '../engine/ability/domains';
import type { Diagnosis, TraitDiagnosis } from '../engine/ability/diagnosis';

const ORIGIN_LABELS: Record<Origin, string> = {
  measured: '実測（記録にあるランプと、ゲージの分かる失敗）',
  implied: '補完（上のランプを取ったので、下も取れるとみなした）',
  guessed: '推定した失敗（同じころに狙っていたランプから判断）',
  bp: '推定した失敗（BP が多すぎて取れないと判断）',
};
const signed = (v: number): string => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}`;
const percent = (p: number): string => `${Math.round(p * 100)}%`;

function OffsetBar({ trait, limit }: { trait: TraitDiagnosis; limit: number }) {
  const x = (v: number) => 50 + (Math.max(-limit, Math.min(limit, v)) / limit) * 50;
  const [zero, end] = [50, x(trait.steps)];
  return (
    <span className="offset-bar" aria-hidden="true">
      <i className="offset-zero" />
      <i
        className={`offset-fill ${trait.steps >= 0 ? 'good' : 'bad'}`}
        style={{ left: `${Math.min(zero, end)}%`, width: `${Math.abs(end - zero)}%` }}
      />
      <i className="offset-range" style={{ left: `${x(trait.steps - trait.marginSteps)}%`, right: `${100 - x(trait.steps + trait.marginSteps)}%` }} />
    </span>
  );
}

function TraitRow({ trait, limit, domain }: { trait: TraitDiagnosis; limit: number; domain: Domain }) {
  const measured = trait.state === 'measured';
  return (
    <details className="offset-row">
      <summary>
        <span className="offset-name">{RULERS[domain].axisLabels[trait.axis]}</span>
        {measured ? <OffsetBar trait={trait} limit={limit} /> : <span className="offset-bar panel-sub">推定中</span>}
        <span className="offset-value">{measured ? `${signed(trait.steps)}段` : '—'}</span>
        <span className="panel-sub offset-count">{trait.attempts} 回</span>
      </summary>
      <div className="offset-detail">
        {measured ? (
          <span>
            誤差の範囲 {signed(trait.steps - trait.marginSteps)}〜{signed(trait.steps + trait.marginSteps)}段
            {Math.abs(trait.steps) < trait.marginSteps && '（得意とも苦手とも言い切れない）'}
          </span>
        ) : (
          <span>記録が足りないため、得意か苦手かはまだ分かりません（苦手という意味ではありません）。</span>
        )}
        {trait.attempts > 0 && (
          <span>
            {RULERS[domain].axisLabels[trait.axis]}の濃い譜面への挑戦 {trait.attempts} 回（180日以内{domain === 'iidx' && 'と、日時のない記録'}）: この傾向がふつうなら {percent(trait.expected / trait.attempts)} のところ、実際は {percent(trait.cleared / trait.attempts)}
          </span>
        )}
        {trait.examples.map((e) => (
          <span key={e.chart.key} className="panel-sub">
            {e.chart.features.levelLabel ?? `≒${RULERS[domain].label(e.chart.features.difficulty)}`} {e.chart.title} — 予想 {percent(e.otherwise)} の {e.lamp} を{e.cleared ? '達成' : '失敗'}
          </span>
        ))}
      </div>
    </details>
  );
}

/** 総合の地力と、傾向ごとの得意・不得意 */
export function AbilityPanel({ diagnosis }: { diagnosis: Diagnosis }) {
  const { lamps, traits, unit, domain } = diagnosis;
  const limit = Math.max(1, ...traits.filter((t) => t.state === 'measured').map((t) => Math.abs(t.steps) + t.marginSteps));
  return (
    <>
      <h3 className="folder-heading">総合の地力</h3>
      <p className="panel-sub">初めての譜面でも、半分の確率で取れる難しさ。ランプごとに別々に推定しています。</p>
      <div className="lamp-tiles">
        {lamps.map((l) => (
          <div key={l.lamp} className="lamp-tile">
            <span className="panel-sub">{l.lamp}</span>
            <strong>{l.label ?? '推定中'}</strong>
            {l.linked && <span className="lamp-linked">{l.linked} 相当</span>}
            <span className="panel-sub">{l.label ? `±${l.marginSteps.toFixed(1)}段` : l.evidence > 10 ? '誤差が大きく、まだ数字にできません' : '記録が足りません'}</span>
            {l.reached && <span className="panel-sub">届いた水準 {l.reached}</span>}
          </div>
        ))}
      </div>
      <details className="panel-sub">
        <summary>
          推定に使った結果 {ORIGINS.reduce((s, k) => s + diagnosis.origins[k], 0).toLocaleString()} 件の内訳
        </summary>
        <ul>
          {ORIGINS.map((k) => <li key={k}>{ORIGIN_LABELS[k]}: {diagnosis.origins[k].toLocaleString()} 件</li>)}
          <li>このうち、いつの記録か分からないもの: {diagnosis.undated.toLocaleString()} 件（弱く数えます）</li>
        </ul>
      </details>
      <h3 className="folder-heading">傾向ごとの得意・不得意</h3>
      <p className="panel-sub">
        その傾向が目立つ譜面で、地力が{unit}の何段ぶん変わるか。右（青）が得意、左（赤）が苦手、白い線は誤差の範囲。行を押すと根拠が出ます。
      </p>
      <div>{traits.map((t) => <TraitRow key={t.axis} trait={t} limit={limit} domain={domain} />)}</div>
      {domain === 'iidx' && (
        <p className="panel-sub">
          「届いた水準」は、そのランプを付けた譜面を難しい順に並べた上位2割の境目です。昔のまま残っている低いランプには引っぱられません。
          難しさは、公式レベルとレーダー値から出した目安で、☆12 は地力表の段に直しています（実際の地力表とは、1〜2段ずれることがあります）。
        </p>
      )}
      {domain === 'bms' && <p className="panel-sub">段数は ☆・★ の難易度表の目盛りです。{diagnosis.hasLinked ? 'sl・st は、☆・★ の表にも載っている譜面から合わせた目安です。' : 'Satellite（sl）・Stella（st）の表を読み込むと、sl・st でも表示します。'}</p>}
    </>
  );
}
