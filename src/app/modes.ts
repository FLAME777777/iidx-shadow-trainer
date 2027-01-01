/** 画面の階層（docs/specs/screens.md の SCR-001）。モードの名前・並び・中身は、ここだけで決める */
export type MenuId = 'mode' | 'menu-training' | 'menu-versus' | 'menu-data';
export type Screen =
  | 'title'
  | MenuId
  | 'bms' | 'dan' | 'editor'
  | 'training' | 'songs' | 'recommend' | 'saved' | 'weak'
  | 'arena' | 'tournament' | 'rival'
  | 'config' | 'detail' | 'sound' | 'library' | 'analytics' | 'tournament-admin';

export interface Mode {
  /** 'controller' は、画面ではなくボタン設定の窓を開く */
  to: Screen | 'controller';
  name: string;
  /** 左に大きく出す英字 */
  en: string;
  text: string;
}

export const MENUS: Record<MenuId, { title: string; info: string; items: readonly Mode[] }> = {
  mode: {
    title: 'MODE SELECT',
    info: '皿で選び、白鍵で決めます',
    items: [
      { to: 'bms', name: 'BMSプレイ', en: 'FREE', text: '持っている曲と、難易度表の曲から選んで遊びます。持っていない曲は、その場で取得できます。' },
      { to: 'menu-training', name: 'トレーニング', en: 'TRAINING', text: '傾向やレベルから作った譜面と、曲の難所に合わせた譜面で練習します。' },
      { to: 'dan', name: '段位認定', en: 'DAN COURSE', text: '難易度表の段位コースに挑戦します。ゲージを引き継いで、続けて遊びます。' },
      { to: 'menu-versus', name: '対戦・大会', en: 'VERSUS', text: '同じ曲を同時に遊んで競うアリーナ、期間の中で競う大会、ライバルとの比較です。' },
      { to: 'editor', name: '譜面創作', en: 'CREATE', text: '曲の音をそのまま使って、自分の譜面を作ります。途中からでも試しに遊べます。' },
      { to: 'menu-data', name: 'データ・設定', en: 'DATA & SETTINGS', text: '記録を調べ、曲と難易度表を追加し、見た目・音・ボタンを設定します。' },
    ],
  },
  'menu-training': {
    title: 'TRAINING',
    info: '練習のしかたを選びます',
    items: [
      { to: 'training', name: '自動生成', en: 'GENERATE', text: '傾向・レベル・BPM を選ぶと、その場で譜面を作ります。曲のファイルは要りません。' },
      { to: 'songs', name: '曲の傾向から練習', en: 'BY SONG', text: 'IIDX と BMS の曲を選ぶと、その曲の難所に合わせた別の譜面を作ります。' },
      { to: 'recommend', name: 'リコメンド', en: 'RECOMMEND', text: 'プレイ記録から、今ランプを更新できそうな譜面と、苦手に合わせた練習を選びます。' },
      { to: 'weak', name: '弱点の対策', en: 'WEAK POINTS', text: '練習の記録を傾向ごとに比べ、伸ばしたい傾向の譜面をすぐに始めます。' },
      { to: 'saved', name: '保存した譜面', en: 'SAVED', text: '保存した設定と、受け取った共有コードから、同じ譜面をもう一度作ります。' },
    ],
  },
  'menu-versus': {
    title: 'VERSUS',
    info: '競いかたを選びます',
    items: [
      { to: 'arena', name: 'アリーナ', en: 'ARENA', text: '部屋に集まって、同じ譜面を同じ時刻に始めます。相手の進みと順位が、遊びながら見えます。' },
      { to: 'tournament', name: '大会に挑戦', en: 'TOURNAMENT', text: '参加している大会の課題曲を、決められた条件で遊びます。' },
      { to: 'rival', name: 'ライバル', en: 'RIVAL', text: '記録のカードを渡し合って、ランプとスコアを比べます。' },
    ],
  },
  'menu-data': {
    title: 'DATA & SETTINGS',
    info: '見たいもの・変えたいものを選びます',
    items: [
      { to: 'config', name: 'プレイ環境', en: 'DISPLAY', text: 'サイド、レーンの形、ノーツの見た目と色、カバーと判定の画像。' },
      { to: 'detail', name: '判定・表示の詳しい設定', en: 'JUDGE', text: '判定の幅、ゲージ、ハイスピード、カバー、プレイ中に出す情報。' },
      { to: 'sound', name: '音と校正', en: 'SOUND', text: '音量、手拍子、ガイド音、判定のオフセット、出力先。' },
      { to: 'controller', name: 'ボタン設定', en: 'CONTROLLER', text: 'コントローラーとキーボードの割り当てと、皿の感度。' },
      { to: 'library', name: '曲と難易度表', en: 'LIBRARY', text: '曲のフォルダと難易度表を追加・更新し、取得した曲を整理します。' },
      { to: 'analytics', name: '記録と分析', en: 'RECORDS', text: 'これまでのプレイの一覧と、傾向ごとの得意・不得意。' },
      { to: 'tournament-admin', name: '大会をひらく・集計する', en: 'ORGANIZE', text: '課題曲とルールを決めて大会を作り、集まった結果を集計します。' },
    ],
  },
};

const PARENTS = new Map<string, MenuId>(Object.entries(MENUS).flatMap(([menu, { items }]) => items.map((m) => [m.to, menu as MenuId] as const)));
/** 1つ上の画面。タイトルより上はない */
export const parentScreen = (screen: Screen): Screen => (screen === 'title' ? 'title' : (PARENTS.get(screen) ?? 'title'));
export const isMenu = (screen: Screen): screen is MenuId => screen in MENUS;
export const modeOf = (screen: Screen): Mode | undefined => Object.values(MENUS).flatMap((m) => m.items).find((m) => m.to === screen);

/** 上へ戻ったときに選んでおく項目 */
const chosen = new Map<MenuId, number>();
export const chosenAt = (menu: MenuId): number => chosen.get(menu) ?? 0;
export const choose = (menu: MenuId, at: number): void => void chosen.set(menu, at);
/** 別の道で開いた画面から戻ったときも、その項目を選んでおく */
export function rememberPath(screen: Screen): void {
  for (let at: string = screen; PARENTS.has(at); at = PARENTS.get(at)!) {
    const menu = PARENTS.get(at)!;
    choose(menu, MENUS[menu].items.findIndex((m) => m.to === at));
  }
}
