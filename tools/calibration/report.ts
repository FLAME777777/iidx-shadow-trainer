// 使い方: node tools/calibration/report.ts <譜面フォルダ> [出力先.md]
// 出力先がすでにあれば、記入欄の内容を引き継ぐ。
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { RADAR_AXES, TRAIT_LABELS, TRAIT_TAGS, analyzeChart, traitLabel } from '../../src/engine/chartTraits.ts';
import { decodeBms, parseBms } from '../../src/engine/bms/parseBms.ts';

const [root, output] = process.argv.slice(2);
if (!root) throw new Error('譜面フォルダを指定してください');

const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((f) => ['.bms', '.bme', '.bml'].includes(extname(f).toLowerCase()))
  .sort((a, b) => a.localeCompare(b, 'ja'));
const cell = (s: string) => s.replaceAll('|', '\\|');
const DIFFICULTY = ['', 'BEGINNER', 'NORMAL', 'HYPER', 'ANOTHER', 'INSANE'];
const BEGINNER = /beginner|ビギナー/i;
const main: string[] = [];
const beginners: string[] = [];
const detail: string[] = [];

/** 記入済みの行（ファイル名 → 記入欄）。行が消えるときに気付けるよう、使った分は取り除く。 */
const answers = new Map<string, string>();
if (output && existsSync(output)) {
  for (const line of readFileSync(output, 'utf8').split(/\r?\n/)) {
    if (line.startsWith('## 各傾向')) break;
    const cells = line.split(/(?<!\\)\|/).map((c) => c.trim());
    // ファイル・曲名・Lv・ノーツ数・傾向・6指標・記入欄
    if (cells.length === 14 && cells[12] && !cells[12].startsWith('正しい傾向') && !/^-+$/.test(cells[12])) {
      answers.set(cells[1], cells[12]);
    }
  }
}
const matches: string[] = [];
for (const file of files) {
  try {
    const bms = parseBms(decodeBms(readFileSync(join(root, file))));
    const t = analyzeChart(bms.notes, bms.speeds);
    const title = [bms.headers.TITLE, bms.headers.SUBTITLE].filter(Boolean).join(' ');
    const seconds = (bms.notes.at(-1)!.timeMs - bms.notes[0].timeMs) / 1000;
    const key = cell(`${dirname(file)} / ${file.split(/[\\/]/).at(-1)}`);
    const row = [
      key,
      cell(title),
      `${DIFFICULTY[Number(bms.headers.DIFFICULTY)] ?? ''} ${bms.headers.PLAYLEVEL ?? '-'}`.trim(),
      `${bms.notes.length} / ${seconds.toFixed(0)}秒`,
    ];
    const answer = answers.get(key) ?? '';
    const radar = RADAR_AXES.map((a) => t.radar[a]);
    // ビギナー譜面は傾向の検証に使わず、レーダーの低域の参考にだけ使う
    if (bms.headers.DIFFICULTY === '1' || BEGINNER.test(`${title} ${file}`)) {
      if (!answer) {
        beginners.push(`| ${[...row, ...radar].join(' | ')} |`);
        continue;
      }
    }
    answers.delete(key);
    const labels = t.tags.map((x) => traitLabel(x, t)).join('・') || '（なし）';
    main.push(`| ${[...row, labels, ...radar, answer].join(' | ')} |`);
    if (answer) matches.push(`| ${[key, answer, labels].join(' | ')} |`);
    detail.push(
      `| ${[cell(file), ...TRAIT_TAGS.map((x) => Math.round(t.shares[x] * 100)), bms.warnings.join('、')].join(' | ')} |`
    );
  } catch (err) {
    main.push(`| ${cell(file)} | 読めませんでした: ${err instanceof Error ? err.message : err} |`);
  }
}
const head = (cols: string[]) => `| ${cols.join(' | ')} |\n|${cols.map(() => '---').join('|')}|`;
const report = `# 譜面の傾向候補（機械判定・未確認）

${head(['ファイル', '曲名', 'Lv表記', 'ノーツ数', '傾向の候補（強い順）', ...RADAR_AXES, '正しい傾向（記入欄）'])}
${main.join('\n')}

## ビギナー譜面（傾向の検証からは除外。レーダーの低域の参考）
${head(['ファイル', '曲名', 'Lv表記', 'ノーツ数', ...RADAR_AXES])}
${beginners.join('\n')}

## 各傾向に該当するノーツの割合（%）
${head(['ファイル', ...TRAIT_TAGS.map((t) => TRAIT_LABELS[t]), '読み取り時の注意'])}
${detail.join('\n')}
`;
if (answers.size > 0) {
  // 記入済みの譜面が見つからないときは、上書きすると記入が失われる
  throw new Error(`記入済みの譜面が見つからないため、書き込みませんでした: ${[...answers.keys()].join(' / ')}`);
}
if (output) writeFileSync(output, report);
else console.log(report);
console.error(`記入済み ${matches.length} 件\n${matches.join('\n')}`);
