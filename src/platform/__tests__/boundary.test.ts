import { describe, expect, it } from 'vitest';

/** 出入口を通さずに使うと、PC 版で差し替えられなくなるもの */
const RULES: [string, RegExp][] = [
  ['設定の保存', /\blocalStorage\s*[.[]|\bsessionStorage\s*[.[]/],
  ['記録の保存', /\bindexedDB\s*[.)[]/],
  ['音', /\bAudioContext\s*\(|\bAudioBuffer|\bAudioNode\b|\bGainNode\b/],
  ['コントローラー', /getGamepads/],
  ['キーボード', /EventListener\(\s*'key(down|up)'/],
  ['ファイルの書き出しとクリップボード', /\.download\s*=|navigator\s*\.\s*(clipboard|storage)/],
  ['フォルダの中の場所', /webkitRelativePath/],
];

const code = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const sources = import.meta.glob<string>(['/src/**/*.{ts,tsx}', '!/src/**/__tests__/**', '!/src/platform/**', '!/src/desktop/**'], { query: '?raw', import: 'default', eager: true });
const files = Object.keys(sources);

describe('ブラウザの機能は、出入口からだけ使う', () => {
  it('調べるファイルがある', () => expect(files.length).toBeGreaterThan(100));

  it('ファイルを選ぶのは、選ぶボタンの中だけ', () => {
    expect(files.filter((f) => /type="file"/.test(sources[f]))).toEqual(['/src/components/FilePick.tsx']);
  });

  it.each(RULES)('%s', (_name, pattern) => {
    expect(files.filter((f) => pattern.test(code(sources[f])))).toEqual([]);
  });
});
