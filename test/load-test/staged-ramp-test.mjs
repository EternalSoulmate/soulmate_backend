// 100 -> 200 -> 300 -> 400 -> 500 순으로 동시 영상 세션 규모를 늘려가며,
// 각 단계에서 연결 성공률/세션 시작 성공률/서버 메모리 변화를 기록한다.
// 어느 수준부터 무너지기 시작하는지 찾는 게 목적 — MAX_CONCURRENT_SESSIONS을
// 미리 크게 풀어둔 서버(env MAX_CONCURRENT_SESSIONS=2000 등)를 대상으로 돌려야
// "설계된 제한"이 아니라 "진짜 한계"를 볼 수 있다.
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import { io } from 'socket.io-client';

const WS_URL = process.env.LOAD_TEST_WS_URL || 'http://127.0.0.1:3996';
const SERVER_PID = process.env.LOAD_TEST_SERVER_PID;
const LEVELS = (process.env.LOAD_TEST_LEVELS || '100,200,300,400,500').split(',').map(Number);
const SESSION_DURATION_MS = parseInt(process.env.LOAD_TEST_DURATION_MS || '6000', 10);
const CONNECT_STAGGER_MS = parseInt(process.env.LOAD_TEST_CONNECT_STAGGER_MS || '5', 10);
const FRAME_INTERVAL_MS = parseInt(process.env.LOAD_TEST_FRAME_INTERVAL_MS || '1000', 10);

function decodeJwtPayload(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}
const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url))).map((u) => ({
  ...u,
  userId: decodeJwtPayload(u.accessToken).id,
}));

function memMB() {
  if (!SERVER_PID) return null;
  try {
    const rssKb = parseInt(execSync(`ps -o rss= -p ${SERVER_PID}`).toString().trim(), 10);
    return rssKb / 1024;
  } catch {
    return null;
  }
}

function fakeFrameBase64(sizeBytes) {
  return Buffer.alloc(sizeBytes, 1).toString('base64');
}

function runSession(user, index, stats, memSamples) {
  return new Promise((resolve) => {
    const sessionId = `ramp-${index}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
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
      stats.connectFailReasons.push(err.message);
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
          frameData: fakeFrameBase64(20_000),
          sequenceNumber,
        });
      }, FRAME_INTERVAL_MS);
      setTimeout(() => {
        socket.emit('stop-video-stream', { sessionId, userId: user.userId });
      }, SESSION_DURATION_MS);
    });
    socket.on('video-stream-error', (payload) => {
      stats.streamFailed += 1;
      stats.streamFailReasons.push(String(payload?.error).slice(0, 80));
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

    setTimeout(finish, SESSION_DURATION_MS + 8000);
  });
}

async function runLevel(level) {
  const stats = {
    connectSuccess: 0, connectFail: 0, connectFailReasons: [],
    streamStarted: 0, streamFailed: 0, streamFailReasons: [], streamQueued: 0,
    stoppedCleanly: 0,
  };
  const memBefore = memMB();
  let memPeak = memBefore ?? 0;
  const memInterval = setInterval(() => {
    const m = memMB();
    if (m && m > memPeak) memPeak = m;
  }, 500);

  const t0 = Date.now();
  const sessions = [];
  for (let i = 0; i < level; i++) {
    const user = users[i % users.length];
    sessions.push(runSession(user, i, stats, []));
    if (CONNECT_STAGGER_MS > 0) await new Promise((r) => setTimeout(r, CONNECT_STAGGER_MS));
  }
  await Promise.all(sessions);
  clearInterval(memInterval);
  const wallSec = ((Date.now() - t0) / 1000).toFixed(1);
  const memAfter = memMB();

  return { level, ...stats, memBefore, memAfter, memPeak, wallSec };
}

async function main() {
  console.log(`대상 서버: ${WS_URL}, 단계: ${LEVELS.join(' -> ')}\n`);
  const results = [];
  for (const level of LEVELS) {
    process.stdout.write(`=== ${level}개 동시 세션 시작 ===\n`);
    const result = await runLevel(level);
    results.push(result);
    console.log(
      `연결 성공 ${result.connectSuccess}/${level}, 실패 ${result.connectFail} | ` +
      `스트림 시작 ${result.streamStarted}, 실패 ${result.streamFailed}, 큐잉 ${result.streamQueued} | ` +
      `정상종료 ${result.stoppedCleanly} | 메모리 ${result.memBefore?.toFixed(0)}MB -> ${result.memAfter?.toFixed(0)}MB (최고 ${result.memPeak?.toFixed(0)}MB) | ${result.wallSec}s`,
    );
    if (result.connectFailReasons.length > 0) {
      const uniq = [...new Set(result.connectFailReasons)].slice(0, 3);
      console.log(`  연결 실패 사유(샘플): ${uniq.join(' | ')}`);
    }
    if (result.streamFailReasons.length > 0) {
      const uniq = [...new Set(result.streamFailReasons)].slice(0, 3);
      console.log(`  스트림 실패 사유(샘플): ${uniq.join(' | ')}`);
    }
    console.log('');
    // 다음 단계 전에 서버가 안정화될 시간을 좀 준다
    await new Promise((r) => setTimeout(r, 2000));
  }

  console.log('\n=== 전체 요약 ===');
  console.table(
    results.map((r) => ({
      level: r.level,
      connectOk: r.connectSuccess,
      connectFail: r.connectFail,
      streamStarted: r.streamStarted,
      streamFailed: r.streamFailed,
      queued: r.streamQueued,
      memBeforeMB: r.memBefore?.toFixed(0),
      memAfterMB: r.memAfter?.toFixed(0),
      memPeakMB: r.memPeak?.toFixed(0),
      wallSec: r.wallSec,
    })),
  );
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ 실패:', err);
    process.exit(1);
  });
