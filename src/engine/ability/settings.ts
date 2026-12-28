/** 能力推定の設定値。決めた理由と、値を変えたときの当たり具合は docs/ability.md */
export const ABILITY_VERSION = '1.1.0';

export interface AbilitySettings {
  /** 記録の効き目が半分になるまでの日数。成功はゆっくり、失敗は速く古びる */
  successHalfLifeDays: number;
  failureHalfLifeDays: number;
  /**
   * 水準の合わせ直しに使う、最近の記録の半減期。成功と失敗を同じ速さで古びさせる。
   * 上の2つだけだと、失敗が先に消えて成功ばかりが残り、見込みが高く出すぎる
   */
  recentHalfLifeDays: number;
  /** 最近の実績で水準を合わせ直すか。false は、当たり具合を比べるときだけ使う */
  recenter: boolean;
  /** 日時のない記録（LR2 など）の効き目 */
  undatedWeight: number;
  /** 上のランプを取ったとき、下のランプも取れるとみなす強さ。HARD を取っても NORMAL を取れるとは限らない */
  impliedWeight: number;
  /** ゲージが分からない記録で、そのランプを狙っていたとみなす割合 */
  attemptShare: number;
  /** そうして狙っていたとみなした失敗の効き目 */
  guessedWeight: number;
  /** 狙ったか分からないが、BP の多さから取れなかったと言えるランプの効き目。0 なら使わない */
  bpWeight: number;
  /** 難易度1あたりの、達成しやすさの変わり方（ロジットの傾き）と、その確かさ */
  slope: number;
  slopeSd: number;
  /** 総合の地力の、記録がないときの見込みと幅（difficulty の単位） */
  overallMean: number;
  overallSd: number;
  /** 傾向の得意・不得意の、記録がないときの幅。小さいほど、少ない記録では動かない */
  traitSd: number;
  /** ランプごとのずれを、全ランプ共通の推定からどこまで離してよいか */
  lampSd: number;
  lampTraitSd: number;
  /** 達成した譜面の難易度を高い順に並べて、上から何割の所を「届いている水準」と読むか */
  reachShare: number;
  /** その水準から読んだ地力の誤差。大きいほど、最近の記録の方を信じる。Infinity なら使わない */
  reachSd: number;
  /** 届いている水準より易しい譜面に残った、日時のない低いランプを推定から外す */
  dropAbandoned: boolean;
  /** 同じ譜面での得意・不得意（譜面との相性）の幅 */
  chartSd: number;
}

export const DEFAULT_ABILITY_SETTINGS: AbilitySettings = {
  successHalfLifeDays: 270,
  failureHalfLifeDays: 45,
  recentHalfLifeDays: 30,
  recenter: true,
  undatedWeight: 0.3,
  impliedWeight: 0.5,
  attemptShare: 0.1,
  guessedWeight: 1,
  bpWeight: 0.5,
  slope: 1,
  slopeSd: 0.3,
  overallMean: 10,
  overallSd: 3,
  traitSd: 0.3,
  lampSd: 0.7,
  lampTraitSd: 0.1,
  reachShare: 0.2,
  reachSd: 1,
  dropAbandoned: true,
  chartSd: 0.7,
};

/** IIDX の CSV 用。変えた所と理由は docs/iidx-ability.md */
export const IIDX_ABILITY_SETTINGS: AbilitySettings = { ...DEFAULT_ABILITY_SETTINGS, guessedWeight: 0.5 };
