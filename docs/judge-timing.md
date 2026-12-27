# 判定幅の設定

`src/engine/judge.ts` の `JUDGE_TIMINGS`。値は前後それぞれの幅（ms）。皿と鍵盤で変えない。

| 設定 | 参考 | PGREAT | GREAT | GOOD | BAD | CN の離し（PG / GR / GD / BAD） |
|---|---|---|---|---|---|---|
| easy | LR2 EASY | 21 | 60 | 120 | 200 | 120 / 120 / 120 / 200 |
| normal | IIDX（これまでの値） | 16.67 | 33.33 | 100 | 150 | 25 / 50 / 120 / 150 |
| hard | LR2 HARD | 15 | 30 | 60 | 200 | 60 / 60 / 60 / 200 |

hard の BAD は normal より広い。早く押しすぎたノーツも BAD として消えるので、甘くなるわけではない。

## 出典
- LR2 の値は、[iidx.org の比較表](https://iidx.org/misc/iidx_lr2_beatoraja_diff) と [LR2 互換の beatoraja 派生版のソース](https://github.com/seraxis/lr2oraja-endlessdream/blob/main/core/src/bms/player/beatoraja/play/JudgeProperty.java) で一致した。
- CN の離しは、同じソースの `LR2` の値。LR2 本体は離しに独立した判定を持たないので、離しを数えるこのアプリに合わせたもの。
- beatoraja 本体の7鍵は、100% で ±20 / 60 / 150、BAD は早い側220・遅い側280（[ソース](https://github.com/exch-bms2/beatoraja/blob/master/src/bms/player/beatoraja/play/JudgeProperty.java)）。難易度表は LR2 を前提に決められているため、easy には LR2 を使う。

## IIDX の値
| | PGREAT | GREAT | GOOD | BAD |
|---|---|---|---|---|
| このアプリ（normal） | 16.67 | 33.33 | 100 | 150 |
| [iidx.org](https://iidx.org/compendium/gauges_and_timing)（2026-12-27 に確認） | 16.67 | 33.33 | 116.67 | 250 |

公式の公表値ではないが、オーナーの資料値（18 / 39 / 96 / 120）は誤りで、iidx.org の値が正しいと確認済み。GOOD と BAD に差があると分かったうえで、normal はこれまでの値のまま使う（2026-12-27 決定）。

## 空打ちの POOR
判定幅の設定には連動させない。どの設定でも、同じレーンのノーツの500ms前から150ms後まで（beatoraja の7鍵と同じ）。
LR2 は1000ms前までで、後ろには出ない。IIDX の範囲は知られていない。

## 記録と分析
- 記録には設定名と数値の両方を残す。再生はその数値で行う。設定が選べるようになる前の記録は normal とみなす。
- プレイの途中で変えた設定は、次に始めるプレイから効く。
- 「ミスが多い配置」と「系統別の成績」は、今の設定と同じ判定幅の記録だけを使う。
