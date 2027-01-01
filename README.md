# IIDX Shadow Trainer

7鍵盤＋ターンテーブル型音楽ゲーム向けの、曲ファイル不要・自動譜面生成型シャドートレーニング用 Web アプリです。

- **公開ページ**: https://flame777777.github.io/iidx-shadow-trainer/ （旧版。再構築中の内容は含まない）
- **現在の状態**: 再構築中（P0：判定と記録の土台＝完了／P1：譜面の傾向分類）

## 免責・権利表記
- 本アプリは個人制作の**非公式ファンメイドツール**であり、beatmania IIDX 等の権利元企業・団体とは一切関係ありません。
- 公式ゲームの画像・フォント・効果音・譜面データは一切同梱していません。
- 16段階のレベル表示は本アプリ独自の練習強度（参考帯域）であり、公式難易度や外部BMS難易度表との厳密な換算を保証するものではありません。

## 主な機能
- 分解・変形（鍵盤を減らして段階的に戻す、右へずらす、左右対称にする、難しい区間をくり返す）
- 鍛えたい傾向（乱打・階段・ガチ押しなど12種のタグ）× 16段階の独自練習強度 × 10種の配置オプション
- 6指標のノーツレーダーと傾向タグ。設定ではなく実際のノーツから測る（定義は `docs/chart-traits.md`）
- 緑数字・白数字・壁型 SUDDEN+/LIFT（画像・動画カバーのローカル IndexedDB 保存対応）・FHS / クラシック 0.25 刻み・ソフラン皿チョン
- Web Audio API による鍵盤・皿独立サウンド（内蔵各3種＋カスタム音源の IndexedDB 永続保存）
- 再生倍率（0.50x〜2.00x）・A-B区間ループ・無限モード・自動ステップアップ・集中モード
- PHOENIXWAN+ / LMT（INFINITASモード）自動検出・E1〜E4 ショートカット・停止中皿スクロール
- サーバー不要・個人情報ゼロの共有コード（`IIDX2-`：配置・倍率同梱＆チェックサム検証）
- 打鍵判定・リザルト・系統別分析。プレイごとに譜面・全打鍵・操作を端末内へ保存し、同じ成績を再計算できる
- 分析画面で、密度の近い別の配置と比べてミスが多い配置を示す（記録が少ないうちは判断しない）
- プレイ記録のファイル書き出し・読み込み
- beatoraja・LR2 の記録から地力と得意・不得意を推定し、選曲をすすめる（`docs/ability.md`、`docs/recommend.md`）。苦手を埋める練習譜面も作る（`docs/weak-practice.md`）
- ライバルとの比較と、打鍵から採点し直して確かめる挑戦状（`docs/versus.md`）
- 同じ譜面を同じ時刻に始めるアリーナ（`docs/arena.md`）。これだけは中継サーバーが要る
- 課題曲とルールを決めて開くカジュアル大会（`docs/tournament.md`）。ファイルを渡し合う
- PC版（Windows 10・11）は開発中。`npm run build:installer` でインストーラーを作れる（`docs/platform.md`）
- 同梱物のライセンスは `public/licenses/`。PC版のインストーラーには FFmpeg（LGPL 3.0 以降）を別のプログラムとして入れる。このリポジトリには入れていない

## 開発・テストコマンド
```powershell
npm install
npm run dev    # ローカル起動
npm test       # Vitest 自動テスト実行
npm run arena  # アリーナの中継サーバーを、この PC で動かす
npm run build  # TypeScript型チェック＆本番ビルド確認
npm audit --omit=dev --audit-level=high
```

生成結果は `generatorGolden.test.ts` で固定している。意図して譜面を変えるときは `src/engine/limits.ts` の
`GENERATOR_VERSION` を上げてから `npx vitest run -u` で更新する。

## 公開
main への push では公開されない。GitHub の Actions タブで「Deploy to GitHub Pages」を選び、Run workflow で手動実行する。

## 名称の変更
アプリ名は `src/engine/identity.ts` の `APP_NAME` だけを変える（画面とページタイトルに反映される）。
`STORAGE_NAMESPACE` は利用者の保存データの住所なので変えない。共有コードの接頭辞を変える場合は、
`ACCEPTED_SHARE_PREFIXES` に旧接頭辞を残す。README・リポジトリ名・`vite.config.ts` の `base` は別途変更する。
