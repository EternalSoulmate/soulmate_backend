// 대기열 알림 수정 사항을 실제 서버에 대고 검증하는 일회성 스크립트.
// 50개 슬롯을 채우고, 51번째 세션을 큐에 등록한 뒤, 활성 세션 하나를 종료시켜
// 자리를 만들어서 큐에 있던 클라이언트가 video-stream-started를 실제로 받는지 확인한다.
import { readFileSync } from 'fs';
import { io } from 'socket.io-client';

const WS_URL = process.env.LOAD_TEST_WS_URL || 'http://127.0.0.1:3996';

function decodeJwtPayload(token) {
  const payload = token.split('.')[1];
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
}

const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url))).map((u) => ({
  ...u,
  userId: decodeJwtPayload(u.accessToken).id,
}));

function connectAndStart(user, index) {
  return new Promise((resolve, reject) => {
    const sessionId = `verify-session-${index}-${Date.now()}`;
    const socket = io(`${WS_URL}/video`, { auth: { token: user.accessToken }, transports: ['websocket'], reconnection: false, forceNew: true });

    socket.on('connect_error', reject);
    socket.on('connection-established', () => {
      socket.emit('start-video-stream', {
        sessionId,
        userId: user.userId,
        quality: { width: 640, height: 480, frameRate: 30, bitrate: 1_000_000 },
        aiProcessingEnabled: false,
      });
    });
    socket.on('video-stream-started', () => resolve({ socket, sessionId, queued: false }));
    socket.on('video-stream-queued', (payload) => resolve({ socket, sessionId, queued: true, queuePosition: payload.queuePosition }));
    socket.on('video-stream-error', (payload) => reject(new Error(`unexpected error: ${payload.error}`)));
  });
}

async function main() {
  console.log('50개 슬롯 채우는 중...');
  const active = [];
  for (let i = 0; i < 50; i++) {
    const result = await connectAndStart(users[i % users.length], i);
    if (result.queued) throw new Error(`세션 ${i}가 큐잉됨 — 50개 미만인데 큐잉되면 안 됨`);
    active.push(result);
  }
  console.log(`50개 세션 활성화 완료. (Active: ${active.length})`);

  console.log('51번째 세션 요청 (큐잉되어야 함)...');
  const queuedResult = await connectAndStart(users[50 % users.length], 50);
  if (!queuedResult.queued) throw new Error('51번째 세션이 큐잉되지 않고 바로 시작됨 — MAX_CONCURRENT_SESSIONS 체크 실패');
  console.log(`✅ 51번째 세션 큐잉 확인 (대기 순위: ${queuedResult.queuePosition})`);

  // 큐에 있던 클라이언트가 나중에 video-stream-started를 받는지 확인할 리스너를 미리 건다.
  const startedFromQueuePromise = new Promise((resolve, reject) => {
    queuedResult.socket.once('video-stream-started', (payload) => resolve(payload));
    setTimeout(() => reject(new Error('10초 안에 video-stream-started를 못 받음 — 대기열 알림 수정이 실제로는 작동 안 함')), 10000);
  });

  console.log('활성 세션 하나 종료해서 자리 만드는 중...');
  const freed = active[0];
  freed.socket.emit('stop-video-stream', { sessionId: freed.sessionId, userId: users[0].userId });

  const startedPayload = await startedFromQueuePromise;
  console.log('✅ 큐에 있던 클라이언트가 실제로 video-stream-started를 받음:', JSON.stringify(startedPayload.sessionId));

  // 정리
  for (const a of active) a.socket.disconnect();
  queuedResult.socket.disconnect();
  console.log('\n🎉 대기열 알림 수정 사항 검증 성공');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ 검증 실패:', err.message);
    process.exit(1);
  });
