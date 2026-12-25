// 使い方: node tools/calibration/report.ts <譜面フォルダ> [出力先.md]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { RADAR_AXES, TRAIT_LABELS, TRAIT_TAGS, analyzeChart } from '../../src/engine/chartTraits.ts';
import { decodeBms, parseBms } from './bmsParser.ts';

const [root, output] = process.argv.slice(2);
if (!root) throw new Error('譜面フォルダを指定してください');

const files = readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter((f) => ['.bms', '.bme', '.bml'].includes(extname(f).toLowerCase()))
  .sort((a, b) => a.localeCompare(b, 'ja'));
const cell = (s: string) => s.replaceAll('|', '\\|');
const DIFFICULTY = ['', 'BEGINNER', 'NORMAL', 'HYPER', 'ANOTHER', 'INSANE'];
const main: string[] = [];
const detail: string[] = [];
for (const file of files) {
  try {
    const bms = parseBms(decodeBms(readFileSync(join(root, file))));
    const t = analyzeChart(bms.notes, bms.speeds);
    const title = [bms.headers.TITLE, bms.headers.SUBTITLE].filter(Boolean).join(' ');
    const seconds = (bms.notes.at(-1)!.timeMs - bms.notes[0].timeMs) / 1000;
    const row = [
      cell(`${dirname(file)} / ${file.split(/[\\/]/).at(-1)}`),
      cell(title),
      `${DIFFICULTY[Number(bms.headers.DIFFICULTY)] ?? ''} ${bms.headers.PLAYLEVEL ?? '-'}`.trim(),
      `${bms.notes.length} / ${seconds.toFixed(0)}秒`,
    ];
    main.push(
      `| ${[...row, t.tags.map((x) => TRAIT_LABELS[x]).join('・') || '（なし）', ...RADAR_AXES.map((a) => t.radar[a])].join(' | ')} |  |`
    );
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

## 各傾向に該当するノーツの割合（%）
${head(['ファイル', ...TRAIT_TAGS.map((t) => TRAIT_LABELS[t]), '読み取り時の注意'])}
${detail.join('\n')}
`;
if (output) writeFileSync(output, report);
else console.log(report);
