/**
 * 1曲ごとの得点の付け方を比べる。作り物の成績で、試合を何度も行う。
 * npx rolldown tools/arena/points.ts --format esm --platform node -o node_modules/.points.mjs && node node_modules/.points.mjs
 *
 * 前提（実測ではない）: 実力は平均80%・標準偏差8%、1曲ごとのぶれは標準偏差4%。曲数は人数分
 */
import { defaultPoints, placeOf, pointsFor } from '../../src/engine/arena/points';
import { createRng } from '../../src/engine/prng';

const GAMES = 4000;
const SKILL = 8;
const WAVER = 4;
const NOTES = 1000;
const TABLES: [string, (n: number) => number[]][] = [
  ['半分に点（既定）', defaultPoints],
  ['2・1・0（前の版）', () => [2, 1]],
  ['全員に差（n-1…0）', (n) => Array.from({ length: n }, (_, i) => n - 1 - i)],
];

const rng = createRng(1);
const normal = () => Math.sqrt(-2 * Math.log(1 - rng())) * Math.cos(2 * Math.PI * rng());
const percent = (n: number) => `${((n / GAMES) * 100).toFixed(0)}%`;

console.log('人数 | 付け方 | 一番強い人が優勝 | 優勝が同点 | 最後の曲で首位が変わる | 試合の終わりに0点の人');
for (const people of [2, 3, 4, 5, 6, 8, 12, 16]) {
  const games = Array.from({ length: GAMES }, () => {
    const skill = Array.from({ length: people }, () => 80 + normal() * SKILL);
    return { skill, songs: Array.from({ length: people }, () => skill.map((s) => Math.round((Math.max(0, Math.min(100, s + normal() * WAVER)) / 100) * NOTES * 2))) };
  });
  for (const [name, table] of TABLES) {
    const points = table(people);
    let [best, tie, turned, zero] = [0, 0, 0, 0];
    for (const { skill, songs } of games) {
      const total = skill.map(() => 0);
      let before: number[] = [];
      for (const scores of songs) {
        before = [...total];
        scores.forEach((s, i) => (total[i] += pointsFor(placeOf(s, scores), people, points)));
      }
      const top = (all: number[]) => all.flatMap((v, i) => (v === Math.max(...all) ? [i] : []));
      const [last, end] = [top(before), top(total)];
      if (end.includes(skill.indexOf(Math.max(...skill)))) best++;
      if (end.length > 1) tie++;
      if (!end.some((i) => last.includes(i))) turned++;
      zero += total.filter((v) => v === 0).length / people;
    }
    console.log([people, name, percent(best), percent(tie), percent(turned), percent(zero)].join(' | '));
  }
}
