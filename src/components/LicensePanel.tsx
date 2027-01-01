import { useState } from 'react';
import { movies } from '../platform/movies';

interface Part {
  name: string;
  use: string;
  license: string;
  site: string;
  files: string[];
}
const FONTS: Part[] = [
  { name: 'Barlow Condensed', use: '文字', license: 'SIL OFL 1.1', site: 'https://github.com/jpt/barlow', files: ['BarlowCondensed-OFL.txt'] },
  { name: 'Lato', use: '文字', license: 'SIL OFL 1.1', site: 'https://www.latofonts.com/', files: ['Lato-OFL.txt'] },
];
/** PC版だけに同梱する、別のプログラム */
const FFMPEG: Part = { name: 'FFmpeg', use: '再生できない映像（mpg・wmv・avi）の変換', license: 'LGPL 3.0 以降', site: 'https://ffmpeg.org/', files: ['FFmpeg-NOTICE.txt', 'LGPL-3.0.txt', 'GPL-3.0.txt'] };

/** 同梱しているものと、そのライセンス（MED-006） */
export function LicensePanel() {
  const [text, setText] = useState<{ file: string; body: string } | null>(null);
  const show = async (file: string) => {
    if (text?.file === file) return setText(null);
    const body = await fetch(`${import.meta.env.BASE_URL}licenses/${file}`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(String(r.status))))).catch(() => '読めませんでした');
    setText({ file, body });
  };
  return (
    <div className="panel" data-part="licenses">
      <div className="panel-header"><h2 className="panel-title">同梱しているソフトウェアとライセンス</h2></div>
      {[...(movies() ? [FFMPEG] : []), ...FONTS].map((p) => (
        <div key={p.name} className="sound-row">
          <div>
            <div>{p.name}（{p.license}）</div>
            <div className="bind-desc">{p.use}・<a href={p.site} target="_blank" rel="noreferrer">{p.site}</a></div>
          </div>
          <div className="inline-row">
            {p.files.map((f) => <button key={f} className={`btn btn-sm ${text?.file === f ? 'active' : ''}`} onClick={() => void show(f)}>{f.replace('.txt', '')}</button>)}
          </div>
        </div>
      ))}
      {text && <pre className="license-text" tabIndex={0}>{text.body}</pre>}
    </div>
  );
}
