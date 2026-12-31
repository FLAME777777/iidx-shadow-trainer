import { WebSocketServer } from 'ws';
import { ArenaLobby } from '../../src/engine/arena/lobby';

/** 送れる1通の大きさ。長い譜面の打鍵ログと、所持譜面の一覧が収まる */
const MAX_MESSAGE_BYTES = 8 * 1024 * 1024;
const TICK_MS = 100;
const HEARTBEAT_MS = 20_000;
/** WebSocket の決まりで、切断の理由は 123 バイトまで */
const REFUSED = 4000;

export function startArenaServer(port: number, host?: string): Promise<{ port: number; close: () => void }> {
  const lobby = new ArenaLobby();
  const server = new WebSocketServer({ port, host, maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakSet<object>();

  server.on('connection', (socket, request) => {
    socket.on('error', () => socket.terminate());
    try {
      const connection = lobby.connect(new URL(request.url ?? '/', 'http://localhost').searchParams, (m) => socket.send(m instanceof Uint8Array ? m : JSON.stringify(m)));
      alive.add(socket);
      socket.on('pong', () => alive.add(socket));
      socket.on('message', (data: Buffer, isBinary) => connection.receive(isBinary ? data : String(data)));
      socket.on('close', () => connection.close());
    } catch (e) {
      socket.close(REFUSED, e instanceof Error ? e.message : '入室できません');
    }
  });

  const timers = [
    setInterval(() => lobby.tick(), TICK_MS),
    // 電源が落ちた端末などは切断が届かないので、返事がなければこちらから切る
    setInterval(() => {
      for (const socket of server.clients) {
        if (!alive.has(socket)) socket.terminate();
        else {
          alive.delete(socket);
          socket.ping();
        }
      }
    }, HEARTBEAT_MS),
  ];

  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.on('listening', () => {
      const address = server.address();
      resolve({
        port: typeof address === 'object' && address ? address.port : port,
        close: () => {
          timers.forEach(clearInterval);
          for (const socket of server.clients) socket.terminate();
          server.close();
        },
      });
    });
  });
}
