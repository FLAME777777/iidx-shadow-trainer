import { useState } from 'react';
import { laneOrderOf } from '../engine/playChart';
import { randomSeed } from '../engine/prng';
import { IDENTITY, mirrored, parseOrder, seedForOrder, shifted, shuffleByColor } from '../engine/randomTrainer';
import type { GeneratorConfig } from '../engine/types';

interface RandomTrainerProps {
  config: GeneratorConfig;
  seed: number;
  onSeed: (seed: number) => void;
}

/** RANDOM の並びを、自分で決める。その並びになる Seed を探して使う */
export function RandomTrainer({ config, seed, onSeed }: RandomTrainerProps) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  if (config.keyLanes) return null;
  const now = laneOrderOf(config, 'random', seed) ?? [...IDENTITY];
  const apply = (order: readonly number[] | null) => {
    if (!order) return setProblem('1〜7を1回ずつ並べてください（例: 7312645）');
    // 毎回違う所から探し、同じ並びでも Seed が偏らないようにする
    const found = seedForOrder(order, config, randomSeed() % 1_000_000);
    if (found === null) return setProblem('この並びを作れませんでした');
    setProblem(null);
    setText('');
    onSeed(found);
  };
  return (
    <details className="random-trainer">
      <summary>並びを指定（今 {now.join('')}）</summary>
      <div className="inline-row">
        {now.map((k, i) => <span key={i} className={`trainer-key ${k % 2 === 1 ? 'white' : 'black'}`}>{k}</span>)}
      </div>
      <form
        className="inline-row"
        onSubmit={(e) => {
          e.preventDefault();
          apply(parseOrder(text));
        }}
      >
        <input type="text" className="text-input" inputMode="numeric" value={text} maxLength={7} placeholder="7312645" aria-label="左の鍵盤からの並び" onChange={(e) => setText(e.target.value)} />
        <button className="btn btn-sm" type="submit">この並びにする</button>
      </form>
      <div className="inline-row">
        <button className="btn btn-sm" onClick={() => apply(IDENTITY)}>正規</button>
        <button className="btn btn-sm" onClick={() => apply(mirrored(now))}>鏡</button>
        <button className="btn btn-sm" aria-label="左へずらす" onClick={() => apply(shifted(now, -1))}>←</button>
        <button className="btn btn-sm" aria-label="右へずらす" onClick={() => apply(shifted(now, 1))}>→</button>
        <button className="btn btn-sm" title="白鍵どうし、黒鍵どうしだけを入れ替えます" onClick={() => apply(shuffleByColor(IDENTITY, randomSeed()))}>白と黒を別々に入れ替え</button>
      </div>
      {problem && <div className="error-text" role="alert">{problem}</div>}
    </details>
  );
}
