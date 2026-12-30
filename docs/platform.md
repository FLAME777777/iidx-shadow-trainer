# 端末との出入口と、画面の組み立て

音・入力・保存・ファイルは `src/platform` だけが端末の機能に触る。PC版は、ここの中身を差し替えて同じ画面を動かす。
ほかの場所で `localStorage` や `navigator.getGamepads` などを直に使うと、`src/platform/__tests__/boundary.test.ts` が落ちる。

| ファイル | 受け持ち | 差し替え方 |
|---|---|---|
| `storage.ts` | 設定など小さな保存 | `setStore` |
| `database.ts` | 記録・画像・BMS の保存（IndexedDB） | `setDatabaseFactory` |
| `sound.ts`（ブラウザ用は `webSound.ts`） | 音を読み込み、時刻を決めて鳴らす | `setSoundOutput` |
| `input.ts` | キーボードとコントローラーの読み取り | `setInput` |
| `files.ts` | ファイルの保存・読み込み・コピー | まだ1通り |

ファイルを選ぶ部品は `src/components/FilePick.tsx` の1つだけ。

`App.tsx` は組み立てだけを受け持つ。

- `src/app` — 動き。再生の開始と停止（`usePlayback`）、1コマごとの処理（`usePlayLoop`）、鍵盤とコントローラー（`usePlayKeys`・`padActions`）、ハイスピード、対戦など
- `src/components/settings` — 設定の各欄
- `src/components/play` — プレイ画面の数字や操作の欄
