/** 難易度表のリスト。表の中身は同梱せず、利用者が選んだ表だけを、利用者の端末が公開元から読む */
export interface TablePreset {
  name: string;
  symbol: string;
  /** 読み込み元。ブラウザから直接読める（公開元がほかのサイトからの読み込みを許可している）もの */
  url: string;
  /** 人が見るページ。読み込み元と違うときだけ */
  page?: string;
  group: TableGroup;
  note: string;
  /** 初めての選択で、印を付けておく */
  recommended?: boolean;
}

/** ブラウザからは読めない表。名前と理由、代わりに使える表を案内する */
export interface UnreadableTable {
  name: string;
  symbol: string;
  page: string;
  group: TableGroup;
  note: string;
}

export const TABLE_GROUPS = {
  normal: '通常',
  insane: '発狂',
  slst: 'Satellite・Stella',
  special: '傾向をしぼった表',
  other: 'そのほか',
} as const;
export type TableGroup = keyof typeof TABLE_GROUPS;

export const TABLE_PRESETS: readonly TablePreset[] = [
  { group: 'normal', name: '通常難易度表', symbol: '☆', url: 'https://darksabun.github.io/table/archive/normal1/header.json', page: 'https://darksabun.club/table/archive/normal1/', note: '第1期の保存版。約630譜面' },
  { group: 'normal', name: 'NEW GENERATION 通常難易度表', symbol: '▽', url: 'https://rattoto10.github.io/second_table/header.json', page: 'https://rattoto10.jounin.jp/table.html', note: '▽1〜12。約4,800譜面。「第2通常難易度表」は、いまはこの表になっています', recommended: true },
  { group: 'insane', name: '発狂BMS難易度表', symbol: '★', url: 'https://darksabun.github.io/table/archive/insane1/header.json', page: 'https://darksabun.club/table/archive/insane1/', note: '★1〜25。2017年で更新が止まった保存版。GENOCIDE 難易度表とほぼ同じ中身です', recommended: true },
  { group: 'insane', name: 'NEW GENERATION 発狂難易度表', symbol: '▼', url: 'https://rattoto10.github.io/second_table/insane_header.json', page: 'https://rattoto10.jounin.jp/table_insane.html', note: '更新が続く発狂表。約2,200譜面。「発狂第2難易度表」の譜面の9割以上が入っています', recommended: true },
  { group: 'insane', name: '第3期 Overjoy', symbol: '★★', url: 'https://rattoto10.github.io/second_table/overjoy_header.json', page: 'https://rattoto10.jounin.jp/table_overjoy.html', note: '発狂より上。約410譜面', recommended: true },
  { group: 'slst', name: 'sl/st（統合）', symbol: '', url: 'https://djhemorrhoid.github.io/tables/slst/', note: 'sl0〜12・st0〜12。約4,900譜面。下の2つをまとめたもの', recommended: true },
  { group: 'slst', name: 'Satellite', symbol: 'sl', url: 'https://stellabms.xyz/sl/table.html', note: 'sl だけ。統合版と重なります' },
  { group: 'slst', name: 'Stella', symbol: 'st', url: 'https://stellabms.xyz/st/table.html', note: 'st だけ。統合版と重なります' },
  { group: 'special', name: 'ウーデオシ小学校', symbol: '', url: 'https://lets-go-time-hell.github.io/Arm-Shougakkou-table/', note: '腕押し。Ude0〜12。約650譜面' },
  { group: 'special', name: 'ディレイjoy', symbol: '', url: 'https://lets-go-time-hell.github.io/Delay-joy-table/', note: 'ディレイ。dl-2〜12。約1,300譜面' },
  { group: 'special', name: 'Luminous', symbol: 'ln', url: 'https://ladymade-star.github.io/luminous/', note: 'LN。ln1〜26' },
  { group: 'other', name: 'Solomon', symbol: '✡', url: 'https://mplwtch.github.io/Solomon/', note: '✡15〜28。約700譜面' },
  { group: 'other', name: 'Dystopia', symbol: 'dy', url: 'https://monibms.github.io/Dystopia/index.html', note: 'dy0〜10。約660譜面' },
];

export const UNREADABLE_TABLES: readonly UnreadableTable[] = [
  { group: 'insane', name: 'GENOCIDE 難易度表', symbol: '★', page: 'https://nekokan.dyndns.info/~lobsak/genocide/insane.html', note: '譜面を見分ける番号（MD5）が載っていないので読めません。中身は「発狂BMS難易度表」とほぼ同じ（1,035譜面のうち1,034が段まで一致）なので、そちらを選んでください' },
  { group: 'insane', name: '発狂第2難易度表', symbol: '▼', page: 'http://bmsinsane2.web.fc2.com/index.html', note: '2015年で更新が止まっていて、直接は読めません。後継の「NEW GENERATION 発狂難易度表」を選んでください' },
  { group: 'special', name: 'Gachimijoy', symbol: '双', page: 'https://su565fx.web.fc2.com/Gachimijoy/gachimijoy.html', note: '公開元の、一覧を返すしくみが止まっています（2026年12月28日に確認）。直るまで、どのアプリからも読めません' },
  { group: 'special', name: 'LN難易度表', symbol: '◆', page: 'http://flowermaster.web.fc2.com/lrnanido/gla/LN.html', note: '公開元の都合で、直接は読めません。段は Luminous と同じです' },
];

/** 表の入口や古いページの URL を入れられたときに、案内する先 */
const ENTRANCES: readonly { page: string; note: string }[] = [
  ...UNREADABLE_TABLES,
  { page: 'https://nekokan.dyndns.info/~lobsak/genocide/', note: UNREADABLE_TABLES[0].note },
  { page: 'https://rattoto10.jounin.jp/', note: '入口のページです。NEW GENERATION 通常・発狂・第3期 Overjoy を、リストから選んでください' },
  { page: 'http://achusi.fc2web.com/nanindex.html', note: '公開が終わったページです。「第3期 Overjoy」をリストから選んでください' },
];
const ALIASES: Readonly<Record<string, string>> = {
  'http://bmsnormal2.syuriken.jp/': 'https://rattoto10.jounin.jp/table.html',
  'https://darksabun.github.io/table/archive/insane1/': 'https://darksabun.club/table/archive/insane1/',
  'https://darksabun.github.io/table/archive/normal1/': 'https://darksabun.club/table/archive/normal1/',
};

/** http と https、末尾の / と index.html の違いを無視して比べる */
const plain = (url: string): string => url.trim().replace(/^https?:\/\//i, '').replace(/index\.html$/i, '').replace(/\/$/, '').toLowerCase();

/** 知っている表のページなら、実際の読み込み元へ直す。読めないと分かっているページなら、理由を投げる */
export function resolveTableUrl(url: string): string {
  const alias = Object.entries(ALIASES).find(([from]) => plain(from) === plain(url))?.[1] ?? url;
  const known = TABLE_PRESETS.find((t) => plain(t.url) === plain(alias) || (t.page && plain(t.page) === plain(alias)));
  if (known) return known.url;
  const entrance = ENTRANCES.find((e) => plain(e.page) === plain(alias));
  if (entrance) throw new Error(entrance.note);
  return url.trim();
}
