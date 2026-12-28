// アリーナの中継サーバーを、この PC で動かす: npm run arena （PORT と HOST で変えられる）
import { runnerImport } from 'vite';

const { module } = await runnerImport('./tools/arena/server.ts');
// 何も指定しなければ、この PC の中だけに開く。LAN に開くときは HOST=0.0.0.0
const host = process.env.HOST ?? '127.0.0.1';
const { port } = await module.startArenaServer(Number(process.env.PORT ?? 8787), host);
console.log(`アリーナの中継サーバー: ws://${host}:${port}`);
