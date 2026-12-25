# レーダー6指標の校正結果

`RADAR_REFERENCE`（値100にあたる量）を、IIDX 公式譜面のノーツレーダー値と照合して決めた記録。
公式の算出式は非公開なので、一致ではなく目盛りの対応づけが目的。譜面データと公式値はリポジトリに入れない。

## 方法
- 各指標の低い所から高い所まで散らばるように48曲を選び、SP の NORMAL〜LEGGENDARIA のうち146譜面で照合した。
- ノーツ数（CN は始点・終点で2）が公式値の一覧と一致した譜面だけを使った。一致しない3譜面と、公式値の載っていない2譜面は除いた。
- 基準量は「実測量 ÷ 公式値 × 100」の中央値を丸めた。公式値が5未満の譜面と、上限の200で頭打ちの譜面は計算から外した。
- 「別の曲で検証」は、曲を2組に分け、片方で決めた基準量をもう片方に当てたときのズレの中央値。

## 決めた基準量
| 指標 | 旧 | 新 | 譜面数 | 相関 | 順位相関 | ズレの中央値 | 別の曲で検証 | 変更 |
|---|---|---|---|---|---|---|---|---|
| NOTES | 12 | 10.6 | 144 | 0.998 | 0.998 | 0.7 | 0.7 / 0.6 | 基準量のみ |
| PEAK | 16 | 19 | 146 | 0.992 | 0.993 | 2.8 | 2.6 / 3.2 | 基準量のみ |
| SCRATCH | 2 | 1.45 | 141 | 0.973 | 0.998 | 0.5 | 0.6 / 0.4 | 加点をやめ、枚数だけにした |
| CHORD | 8 | 4.5 | 137 | 0.986 | 0.994 | 2.9 | 3.7 / 2.1 | 皿との同時も数える |
| CHARGE | 10 | 1.5 | 37 | 0.954 | 0.977 | 4.5 | 3.4 / 7.7 | 計算式を変更 |
| SOFRAN | 50 | 0.8 | 55 | 0.857 | 0.938 | 9.1 | 9.1 / 11.6 | 計算式を変更 |

## 計算式を変えた理由
基準量だけを変えたときは、CHARGE は相関 0.87、SOFRAN は 0.50 で、目盛りを対応づけられなかった。
- **CHARGE**: 同じ本数・長さでも、保持中に叩くノーツが多い譜面ほど公式値が大きい。保持秒数をやめ、本数と「別の CN を
  押さえている間に叩くノーツ」だけで数える。何本押さえていても1個は1点（重複させると、CN だらけの生成譜面で 4000 を超えた）。
- **SOFRAN**: BPM の動きが同じでも、ノーツの多い難易度ほど公式値が大きい。小さな BPM 変化でも値が付く。
  「速度変化から4秒以内に叩くノーツ」を、変化幅の4乗根で重み付けして数える形にした。
- **SCRATCH**: 連皿や鍵盤と重なる皿への加点をやめ、枚数だけにした。加点があると連皿の多い譜面で公式より大きく出る
  （ズレの中央値 1.2 → 0.5）。「難しさではなく量」という方針にも合う。
- **CHORD**: 皿を含めない場合は相関 0.965、含めると 0.986。

傾向タグ「ソフラン」の判定は旧式のまま（速度のずれと変化量）で、今回の変更ではどのタグの判定も変えていない。

## 分かっている限界
- 公式値は200で止まる。こちらは上限を設けない（BMS の譜面は IIDX の上限の外にあるため）。極端な譜面では 200 を大きく超える。
- SOFRAN は、変化が10回を超える譜面で公式より大きく出やすい。公式値が100を超える所の差は当てにしない。
- 式の候補は同じ48曲で比べて選んだ。CHARGE と SOFRAN は該当曲が少なく、他の4指標より不確か。
- 照合元の BPM 情報には停止やスクロール変化がない。それらの重みは仮のまま。

## 低域の参考（BMS のビギナー譜面）
傾向タグの検証には使わず、低い側の目盛りの確認にだけ使う。3譜面の値は NOTES 12〜19、PEAK 18〜22、CHORD 1以下。

## 譜面ごとのズレ（こちらの値 − 公式値）
「—」は両方0、「頭打ち」は公式値が上限の200。

| 譜面 | NOTES | PEAK | SCRATCH | CHARGE | CHORD | SOFRAN |
|---|---|---|---|---|---|---|
| 2hot2eat SPA | +1 | -5 | 0 | — | 0 | +11 |
| 2hot2eat SPH | 0 | -2 | 0 | — | 0 | -2 |
| 2hot2eat SPN | 0 | +2 | +1 | — | 0 | 0 |
| Agnus Dei SPA | +1 | +2 | +1 | — | +8 | +4 |
| Agnus Dei SPH | +1 | -4 | +1 | — | +9 | -2 |
| Agnus Dei SPN | +1 | +1 | 0 | — | +1 | -16 |
| Ah Hah Yeah SPA | 0 | +10 | -7 | — | 0 | +18 |
| Ah Hah Yeah SPH | 0 | +2 | -2 | — | +1 | +3 |
| Ah Hah Yeah SPN | 0 | -3 | 0 | — | +1 | -1 |
| ALL I NEED YOUR LOVE SPA | +1 | 0 | -1 | — | -4 | — |
| ALL I NEED YOUR LOVE SPH | +1 | 0 | 0 | — | -3 | — |
| ALL I NEED YOUR LOVE SPN | +1 | -1 | 0 | — | 0 | — |
| avant-guerre SPA | +2 | -3 | — | — | -1 | +10 |
| avant-guerre SPH | +2 | -6 | — | — | -1 | +1 |
| avant-guerre SPN | 0 | +2 | — | — | 0 | +4 |
| BALLAD FOR YOU SPA | 0 | +11 | 0 | — | +1 | — |
| BALLAD FOR YOU SPH | 0 | +4 | 0 | — | +2 | — |
| BALLAD FOR YOU SPN | 0 | +5 | 0 | — | +1 | — |
| BLACK or WHITE? SPA | -7 | -3 | -1 | -47 | +20 | — |
| BLACK or WHITE? SPH | -3 | 0 | 0 | -8 | -8 | — |
| BLACK or WHITE? SPN | -3 | +3 | 0 | 0 | -1 | — |
| Click Again SPA | -1 | +11 | -1 | — | -7 | — |
| Click Again SPH | -1 | +3 | 0 | — | -2 | — |
| Click Again SPN | 0 | -2 | 0 | — | 0 | — |
| Cyber Force SPA | 0 | +1 | 0 | — | -6 | — |
| Cyber Force SPH | +1 | +4 | 0 | — | -4 | — |
| Cyber Force SPN | 0 | -1 | 0 | — | -1 | — |
| DIAMOND CROSSING SPA | -5 | +4 | +1 | 頭打ち | +20 | — |
| DIAMOND CROSSING SPH | -6 | -6 | +1 | +50 | 0 | — |
| DIAMOND CROSSING SPN | -7 | -15 | +1 | +11 | +2 | — |
| DEATH†ZIGOQ SPA | -1 | -4 | -6 | 0 | +30 | — |
| DEATH†ZIGOQ SPH | -1 | -3 | -3 | +1 | -5 | — |
| DEATH†ZIGOQ SPL | 頭打ち | -7 | -2 | 0 | 頭打ち | — |
| DEATH†ZIGOQ SPN | -1 | +6 | -1 | +1 | 0 | — |
| Dusk Endir SPA | -3 | +6 | 0 | -6 | 0 | — |
| Dusk Endir SPH | -2 | 0 | -1 | -7 | -5 | — |
| Dusk Endir SPN | -2 | +2 | -1 | +1 | -1 | — |
| DXY! SPA | -2 | -6 | -1 | — | +11 | — |
| DXY! SPH | -2 | -4 | -1 | — | +5 | — |
| DXY! SPN | -2 | -6 | -1 | — | 0 | — |
| era SPA | 0 | -1 | 0 | — | 0 | -9 |
| era SPH | 0 | 0 | 0 | — | 0 | -11 |
| era SPN | 0 | +1 | 0 | — | +1 | -13 |
| FLOWERS for ALBION SPH | +2 | +1 | 0 | — | +1 | -8 |
| FLOWERS for ALBION SPN | +1 | 0 | 0 | — | 0 | -7 |
| Frisk And Squeak SPA | +1 | 0 | -6 | — | -5 | — |
| Frisk And Squeak SPH | +1 | -1 | -3 | — | -1 | — |
| Frisk And Squeak SPN | +1 | +3 | +1 | — | -1 | — |
| Grand Chariot SPA | -2 | +7 | -3 | -20 | +3 | — |
| Grand Chariot SPH | -1 | -1 | 0 | -1 | -4 | — |
| Grand Chariot SPN | 0 | 0 | 0 | 0 | -2 | — |
| Hitch Hiker2 SPA | +4 | +1 | +2 | — | +3 | — |
| Hitch Hiker2 SPH | +4 | +2 | +2 | — | +3 | — |
| Hitch Hiker2 SPL | +6 | +6 | +1 | — | +4 | — |
| Hitch Hiker2 SPN | +3 | +1 | +3 | — | +1 | — |
| hora de verdad SPA | 0 | +7 | 0 | +1 | +24 | -6 |
| hora de verdad SPH | 0 | -1 | 0 | +3 | 0 | -2 |
| hora de verdad SPN | -1 | +1 | 0 | +1 | +1 | 0 |
| IDC feat.REVERBEE SPA | 0 | +6 | +31 | 0 | -7 | — |
| IDC feat.REVERBEE SPH | 0 | +4 | +12 | 0 | -3 | — |
| IDC feat.REVERBEE SPN | 0 | 0 | +3 | 0 | -1 | — |
| Ignis†Ir&aelig; SPA | -8 | 0 | -10 | +37 | +5 | -10 |
| Ignis†Ir&aelig; SPH | -6 | +2 | -1 | -5 | -6 | -6 |
| Ignis†Ir&aelig; SPN | -3 | -2 | -1 | -2 | -2 | -2 |
| I'm so Happy SPA | -2 | -5 | +1 | -18 | -9 | — |
| I will be back SPA | +3 | +2 | -1 | +3 | +11 | — |
| I will be back SPH | +2 | -1 | -1 | +2 | 0 | — |
| I will be back SPN | +1 | +1 | -1 | +1 | +1 | — |
| LAX5 feat.Ryota Yoshinari SPA | 0 | +1 | 0 | — | +4 | — |
| LAX5 feat.Ryota Yoshinari SPH | 0 | +3 | 0 | — | -6 | — |
| LAX5 feat.Ryota Yoshinari SPN | 0 | +2 | 0 | — | -1 | — |
| MARLIN SPA | 0 | +1 | -6 | — | +17 | — |
| mind the gap SPA | +2 | +3 | +1 | — | +2 | +20 |
| mind the gap SPH | +2 | -3 | 0 | — | +1 | +9 |
| mind the gap SPN | +1 | +6 | +1 | — | 0 | +11 |
| op.31 叙情 SPA | +2 | +3 | 0 | — | -3 | +386 |
| op.31 叙情 SPH | +2 | 0 | +1 | — | -1 | +288 |
| op.31 叙情 SPN | +1 | -2 | +1 | — | 0 | +59 |
| PARANOIA survivor MAX SPA | 0 | +4 | 0 | — | +12 | +260 |
| PARANOIA survivor MAX SPH | 0 | +6 | +1 | — | +6 | +104 |
| PARANOIA survivor MAX SPN | 0 | +4 | 0 | — | +4 | +49 |
| Plan 8 SPA | +1 | +13 | +55 | — | +11 | — |
| Plan 8 SPH | 0 | +1 | -2 | — | -11 | — |
| Plan 8 SPN | 0 | +4 | -2 | — | -1 | — |
| Psycho Sheep Riddim SPA | -2 | -3 | -4 | +13 | -4 | — |
| Psycho Sheep Riddim SPH | -1 | -2 | -1 | +5 | 0 | — |
| Psycho Sheep Riddim SPN | 0 | -4 | +1 | — | 0 | — |
| quick master SPA | +2 | +1 | +3 | — | +4 | — |
| quick master SPH | +2 | +3 | +2 | — | +3 | — |
| quick master SPN | 0 | 0 | +1 | — | +1 | — |
| rainbow flyer SPA | +3 | +2 | +1 | — | -6 | — |
| rainbow flyer SPH | +2 | -4 | +1 | — | -1 | — |
| rainbow flyer SPN | +1 | -4 | 0 | — | 0 | — |
| Red. by Jack Trance SPA | 0 | +5 | +117 | +4 | +21 | — |
| Red. by Jack Trance SPH | -1 | -2 | +60 | +4 | -11 | — |
| Red. by Jack Trance SPN | 0 | +3 | +14 | +2 | -3 | — |
| Say YEEEAHH SPA | +1 | +4 | 0 | — | +19 | — |
| Say YEEEAHH SPH | +1 | +1 | 0 | — | -8 | — |
| Say YEEEAHH SPN | 0 | +1 | 0 | — | -1 | — |
| SPEED ROCKER SPA | 0 | +6 | +1 | 0 | 0 | — |
| SPEED ROCKER SPH | 0 | -1 | +1 | +1 | 0 | — |
| SPEED ROCKER SPN | 0 | -2 | +1 | +1 | 0 | — |
| Substance SPA | 0 | -2 | -4 | — | -13 | -7 |
| Substance SPH | 0 | -2 | -1 | — | -3 | -48 |
| Substance SPN | 0 | 0 | 0 | — | 0 | -51 |
| SYNC-ANTHEM SPA | +1 | +7 | -1 | — | +16 | +2 |
| SYNC-ANTHEM SPH | 0 | -3 | 0 | — | -9 | 0 |
| SYNC-ANTHEM SPN | 0 | +4 | 0 | — | 0 | 0 |
| TRANOID SPA | +1 | +11 | 0 | — | +17 | +22 |
| TRANOID SPH | +1 | +2 | 0 | — | +10 | +16 |
| TRANOID SPL | -1 | -6 | -1 | +25 | +47 | +26 |
| TRANOID SPN | 0 | +6 | +1 | — | +3 | +4 |
| Twelfth Style SPA | 0 | -3 | 0 | — | -7 | — |
| Twelfth Style SPH | 0 | -1 | -1 | — | -3 | — |
| Twelfth Style SPL | +1 | -10 | -7 | — | +9 | — |
| Twelfth Style SPN | +1 | 0 | 0 | — | -1 | — |
| Verflucht SPA | 0 | -6 | 0 | — | +21 | — |
| Verflucht SPH | -1 | -2 | 0 | — | 0 | — |
| Verflucht SPL | 頭打ち | -22 | -7 | -2 | +57 | — |
| Verflucht SPN | 0 | -1 | 0 | — | 0 | — |
| WHA SPA | -4 | +7 | +39 | -25 | +10 | — |
| WHA SPH | -2 | -2 | -1 | +1 | -6 | — |
| WHA SPN | -1 | +4 | -5 | — | -1 | — |
| ≡＋≡ SPA | 0 | -1 | 0 | — | +7 | — |
| ≡＋≡ SPH | 0 | -2 | 0 | — | -6 | — |
| ≡＋≡ SPL | -3 | -11 | -6 | +20 | 頭打ち | — |
| ≡＋≡ SPN | 0 | +4 | +1 | — | -3 | — |
| ディスコルディア SPA | -10 | +16 | -1 | +102 | +20 | -29 |
| ディスコルディア SPH | -6 | -3 | 0 | -7 | -7 | -18 |
| ディスコルディア SPN | -4 | -2 | 0 | -1 | -2 | -9 |
| 駅猫のワルツ SPA | +5 | +5 | +1 | — | -2 | — |
| 駅猫のワルツ SPH | +4 | -7 | +1 | — | +2 | — |
| 駅猫のワルツ SPN | +2 | 0 | +1 | — | +2 | — |
| 明鏡止水 SPA | 0 | +6 | 0 | — | -10 | -44 |
| 明鏡止水 SPH | 0 | +4 | 0 | — | -8 | -35 |
| 明鏡止水 SPN | 0 | 0 | 0 | — | -2 | -23 |
| システムロマンス SPA | 0 | -3 | 0 | — | -15 | — |
| システムロマンス SPH | 0 | +4 | 0 | — | -10 | — |
| システムロマンス SPN | 0 | 0 | 0 | — | -1 | — |
| 廿 SPA | +1 | +7 | -5 | — | -12 | -9 |
| 廿 SPH | +1 | -2 | -4 | — | -3 | -8 |
| 廿 SPL | +2 | -5 | +11 | — | +11 | -9 |
| 廿 SPN | 0 | +5 | 0 | — | -1 | -5 |
| 惑星鉄道 SPA | +1 | -2 | -1 | -8 | -15 | +177 |
| 惑星鉄道 SPH | +1 | -5 | +1 | -8 | -6 | +70 |
| 惑星鉄道 SPN | -1 | +4 | 0 | -3 | -2 | -5 |

## やり直すとき
`node tools/calibration/radarCompare.ts <照合用JSONのフォルダ> [--charts]`
