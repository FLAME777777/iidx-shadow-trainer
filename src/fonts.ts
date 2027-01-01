/** 同梱のフォント。どれも OFL 1.1（public/licenses）。端末に入っているフォントに頼らず、判定文字の形をそろえる */
import '@fontsource/lato/latin-900.css';
import '@fontsource/barlow-condensed/latin-500.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';

/** キャンバスに描く前に、読み終えておく。CSS で使わない文字は、頼まないと読まれない */
export const fontsReady: Promise<unknown> = typeof document === 'undefined' || !document.fonts
  ? Promise.resolve()
  : Promise.all(['900 40px Lato', '600 20px "Barlow Condensed"'].map((f) => document.fonts.load(f))).catch(() => undefined);
