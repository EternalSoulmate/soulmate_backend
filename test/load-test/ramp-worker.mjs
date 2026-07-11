// staged-ramp-test-clustered.mjs의 워커 프로세스. 부모가 IPC로 {startIndex, count}를
// 보내면 그만큼의 영상 세션을 직접 만들어서 돌리고, 끝나면 집계 결과를 부모에게 보낸다.
// 여러 워커 프로세스로 나눠서 돌리는 이유: 단일 Node 프로세스(싱글 이벤트 루프)로
// 수천 개의 동시 소켓 handshake/타이머를 관리하면 클라이언트 자체가 병목이 되어
// 서버의 진짜 한계보다 먼저 실패가 나기 시작한다(CPU 대신 이벤트 루프 지연 발생).
import { readFileSync } from 'fs';
import { io } from 'socket.io-client';

const WS_URL = process.env.LOAD_TEST_WS_URL || 'http://127.0.0.1:3996';
const SESSION_DURATION_MS = parseInt(process.env.LOAD_TEST_DURATION_MS || '6000', 10);
const FRAME_INTERVAL_MS = parseInt(process.env.LOAD_TEST_FRAME_INTERVAL_MS || '1000', 10);
const CONNECT_STAGGER_MS = parseFloat(process.env.LOAD_TEST_CONNECT_STAGGER_MS || '2');

function decodeJwtPayload(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}
const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url))).map((u) => ({
  ...u,
  userId: decodeJwtPayload(u.accessToken).id,
}));

const FRAME_DATA = Buffer.alloc(20_000, 1).toString('base64');

function runSession(user, globalIndex, stats) {
  return new Promise((resolve) => {
    const sessionId = `wk${process.pid}-${globalIndex}-${Date.now()}`;
    const socket = io(`${WS_URL}/video`, {
      auth: { token: user.accessToken },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
      timeout: 20000,
    });

    let frameTimer;
    let sequenceNumber = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearInterval(frameTimer);
      socket.disconnect();
      resolve();
    };

    socket.on('connect_error', (err) => {
      stats.connectFail += 1;
      stats.reasons[err.message] = (stats.reasons[err.message] || 0) + 1;
      finish();
    });
    socket.on('connection-error', () => {
      stats.connectFail += 1;
      finish();
    });
    socket.on('connection-established', () => {
      stats.connectSuccess += 1;
      socket.emit('start-video-stream', {
        sessionId,
        userId: user.userId,
        quality: { width: 640, height: 480, frameRate: 30, bitrate: 1_000_000 },
        aiProcessingEnabled: false,
      });
    });
    socket.on('video-stream-started', () => {
      stats.streamStarted += 1;
      frameTimer = setInterval(() => {
        sequenceNumber += 1;
        socket.emit('video-frame', {
          sessionId,
          frameId: `f-${sequenceNumber}`,
          timestamp: Date.now(),
          frameData: FRAME_DATA,
          sequenceNumber,
        });
      }, FRAME_INTERVAL_MS);
      setTimeout(() => socket.emit('stop-video-stream', { sessionId, userId: user.userId }), SESSION_DURATION_MS);
    });
    socket.on('video-stream-error', () => {
      stats.streamFailed += 1;
      finish();
    });
    socket.on('video-stream-queued', () => {
      stats.streamQueued += 1;
      finish();
    });
    socket.on('video-stream-stopped', () => {
      stats.stoppedCleanly += 1;
      finish();
    });

    setTimeout(finish, SESSION_DURATION_MS + 10000);
  });
}

process.on('message', async (msg) => {
  if (msg.type !== 'run') return;
  const { startIndex, count, level } = msg;

  const stats = {
    connectSuccess: 0, connectFail: 0, streamStarted: 0, streamFailed: 0,
    streamQueued: 0, stoppedCleanly: 0, reasons: {},
  };

  const t0 = Date.now();
  const sessions = [];
  for (let i = 0; i < count; i++) {
    const globalIndex = startIndex + i;
    const user = users[globalIndex % users.length];
    sessions.push(runSession(user, globalIndex, stats));
    if (CONNECT_STAGGER_MS > 0) await new Promise((r) => setTimeout(r, CONNECT_STAGGER_MS));
  }
  await Promise.all(sessions);
  const wallMs = Date.now() - t0;

  process.send({ type: 'done', level, pid: process.pid, stats, wallMs });
});

process.send({ type: 'ready', pid: process.pid });
