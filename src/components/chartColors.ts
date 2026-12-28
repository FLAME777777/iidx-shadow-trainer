/** グラフの色。暗い面（#0c1018）の上で、明るさ・彩度・色覚の違いによる見分けやすさを確かめてある */
export const CHART_COLORS = {
  mine: '#38a3e0',
  best: '#d08a1e',
  fast: '#38a3e0',
  slow: '#e0605a',
  perfect: '#3fae8f',
  muted: '#64748b',
  gauge: '#1f6b52',
  gaugeClear: '#9c4436',
} as const;

/** スコアの段。高いほど明るい1色の濃淡にして、色の見え方によらず順番が分かるようにする */
export const GRADE_COLORS = {
  AAA: '#c4e4f8', AA: '#82c3ec', A: '#4aa3dc', B: '#2f88c3', C: '#2670a2', D: '#205a82', E: '#1b4564', F: '#16324a',
} as const;
