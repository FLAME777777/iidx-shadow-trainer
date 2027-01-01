# 端末との出入口と、画面の組み立て

音・入力・保存・ファイルは `src/platform` だけが端末の機能に触る。PC版は、ここの中身を差し替えて同じ画面を動かす。
ほかの場所で `localStorage` や `navigator.getGamepads` などを直に使うと、`src/platform/__tests__/boundary.test.ts` が落ちる。

| ファイル | 受け持ち | 差し替え方 |
|---|---|---|
| `storage.ts` | 設定など小さな保存 | `setStore` |
| `database.ts` | 記録・画像・BMS の保存（IndexedDB） | `setDatabaseFactory` |
| `sound.ts`（ブラウザ用は `webSound.ts`） | 音を読み込み、時刻を決めて鳴らす | `setSoundOutput` |
| `input.ts` | キーボードとコントローラーの読み取り | `setInput` |
| `files.ts` | ファイルの保存・読み込み・コピー、覚えておく曲フォルダ | 曲フォルダだけ `setSongFolders` |
| `links.ts` | 配布元のリンクの読み込み、zip 以外の書庫、いつものブラウザで開くこと | `setLinks` |
| `movies.ts` | 再生できない旧い映像の変換。ブラウザにはない | `setMovies` |
| `leaving.ts` | ほかの窓やタブへ切り替えたことの知らせ | `setLeavingWatch` |

記録と設定は「保存・共有コード」から1つのファイルに書き出せる（`src/engine/backup.ts`）。Web版からPC版への引き継ぎも、このファイルで行う。
記録・お気に入り・保存した譜面は足し合わせ（譜面創作モードで作った譜面と段位の成績も入る）、設定・割り当て・カバー・音は、置き換えるかを聞く。端末ごとに違う「音の出し方」と曲フォルダは入れない。

ファイルを選ぶ部品は `src/components/FilePick.tsx` の1つだけ。

`App.tsx` は組み立てだけを受け持つ。

- `src/app` — 動き。再生の開始と停止（`usePlayback`）、1コマごとの処理（`usePlayLoop`）、鍵盤とコントローラー（`usePlayKeys`・`padActions`）、ハイスピード、対戦など
- `src/components/settings` — 設定の各欄
- `src/components/play` — プレイ画面の数字や操作の欄

## PC版（`src/desktop` と `desktop/`）

`src/desktop/main.ts` が音と入力の出入口を Rust のものに替えてから、Web版と同じ画面を開く。

- **時刻** — Rust の時計（QPC）を `performance.now()` の目盛りに直して使う（`nativeClock.ts`）。音の時刻は、機器が実際に鳴らした位置から求める
- **入力** — Raw Input を専用のスレッドで受け、届いた瞬間に時刻を付ける（`desktop/core/src/input.rs`）。1つ1つの変化を、その時刻のまま判定に渡すので、画面のコマの長さは精度に影響しない
- **鍵盤の二重の届き方** — 同じ打鍵が WebView2 からも届く。再生中は Rust の分だけ、止まっている間は画面の分だけを通す（`keySources.ts`）
- **叩いた音** — 譜面を開いたときに、レーンごとの音の表を Rust へ渡しておく。叩いた音は画面を通さずに鳴る（`desktop/app/src/key_sounds.rs`）。どの音を選ぶかは画面側と同じ規則で、`desktop/app/tests/same_as_page.json` の記録を両方のテストで突き合わせる
- **音の出し方** — 既定は共有、選んだときだけ排他。排他を使えない機器では共有に戻し、画面に出す。機器が抜けたら再生を止めて開き直す
- **保存** — 置き場所は `%LOCALAPPDATA%` の、アプリの名前のフォルダ。設定は `settings.json` に丸ごと書き、書き終えてから名前を入れ替える。記録・画像・取り込んだ成績は、Web版と同じ作りのデータベース（IndexedDB）で、同じフォルダの中にある。書き込み中の強制終了は `node tools/verify/crash.mjs` で確かめる
- **窓** — 初めては全画面（枠なし）。F11 で切り替え、大きさと場所を `window.json` に覚える（`desktop/app/src/window.rs`）。閉じるときは、画面が途中の記録を書き終えてから終わる。待つのは3秒まで。確かめるのは `node tools/verify/closing.mjs` と `window.mjs`
- **インストーラー** — `npm run build:installer`。管理者の権限はいらない。署名は付けていない。消しても記録は残る。確かめるのは `tools/verify/installer.ps1`。保存場所の名前（`tauri.conf.json` の identifier）は変えない。変えると、今までの記録が見えなくなる
- **曲フォルダ** — 登録は利用者フォルダの `song-folders.json`。起動のたびに一覧を作り、大きさと更新日時が前と違う譜面だけを読む（`songFolders.ts`）。中身は `http://songs.localhost/` から読み、登録したフォルダの外は指せない。リンク（ジャンクション）の先は読まない
- **リンクと書庫** — 配布元からは Rust が読む（`desktop/app/src/links.rs`）。rar・7z・lzh は、Windows に付属の `archiveint.dll` を直接呼んで開き、それが対応しないソリッドの RAR だけは `rars` で開く（`archives.rs`）。一時ファイルは作らない
- **旧い映像** — 同梱の ffmpeg（LGPL 版）を別のプログラムとして動かし、mp4 に変えて控える（`desktop/app/src/movies.rs`、`docs/specs/media.md` の MED-005）。組み立ての前に `tools/ffmpeg.mjs` が決まった版を取得し、`desktop/app/ffmpeg` に置く（リポジトリには入れない）
- **リプレイ** — 録画に音を入れるため、WebView2 の音で鳴らす。排他の間は、その間だけ機器を空ける

XInput の機器（Xbox のコントローラーなど）は、ブラウザと PC版でボタンの番号が違うことがある。そのときは割り当て直す。
