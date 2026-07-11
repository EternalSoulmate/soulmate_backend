// 영상 소켓 파이프라인 부하 테스트: 다수의 클라이언트가 동시에 /video 네임스페이스에
// 접속해서 세션을 시작하고, video-frame/audio-frame을 주기적으로 보낸 뒤 세션을 종료한다.
// Gemini/S3/Lambda/Google STT처럼 실제 외부 API를 부르는 구간(세그먼트 업로드,
// 음성 인식, 감정 분석, 최종 일기 생성)은 로컬에 키가 없어 검증 범위에서 제외한다 —
// 이 스크립트는 그 앞단(소켓 연결/인증, 세션 시작·종료, 프레임 수신·버퍼링·레이트리밋·
// 메모리 추적, 동시 세션 수 제한)까지만 부하를 건다.
//
// 사전 준비: node test/load-test/seed-users.mjs 로 test/load-test/users.json을 먼저 만들어야 한다.
// 실행: node test/load-test/video-socket.mjs
import { readFileSync } from 'fs';
import { execSync } from 'child_process';
import { io } from 'socket.io-client';

const WS_URL = process.env.LOAD_TEST_WS_URL || 'http://127.0.0.1:3996';
const TARGET_SESSIONS = parseInt(process.env.LOAD_TEST_SESSIONS || '60', 10); // MAX_CONCURRENT_SESSIONS(50)보다 일부러 크게
const RAMP_INTERVAL_MS = parseInt(process.env.LOAD_TEST_RAMP_MS || '200', 10); // 세션 시작 간격
const SESSION_DURATION_MS = parseInt(process.env.LOAD_TEST_DURATION_MS || '15000', 10);
const FRAME_INTERVAL_MS = parseInt(process.env.LOAD_TEST_FRAME_INTERVAL_MS || '500', 10);
const SERVER_PID = process.env.LOAD_TEST_SERVER_PID; // 지정하면 메모리 사용량을 주기적으로 샘플링
const SEND_AUDIO = process.env.LOAD_TEST_SEND_AUDIO === 'true'; // 실제 STT 키가 있을 때만 켤 것

function decodeJwtPayload(token) {
  const payload = token.split('.')[1];
  const json = Buffer.from(payload, 'base64url').toString('utf8');
  return JSON.parse(json);
}

const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url))).map((u) => ({
  ...u,
  userId: decodeJwtPayload(u.accessToken).id,
}));

if (users.length === 0) {
  console.error('users.json이 비어있습니다. seed-users.mjs를 먼저 실행하세요.');
  process.exit(1);
}

const stats = {
  connectSuccess: 0,
  connectFail: 0,
  streamStarted: 0,
  streamRejected: 0, // userId 스푸핑/권한 오류 등
  streamQueued: 0, // 서버 용량 초과로 대기열
  frameAcceptedApprox: 0, // video-frame-display를 자기 자신 room에서 못 받으므로(1인 세션) 대신 에러 없음을 카운트
  frameErrors: 0,
  stoppedCleanly: 0,
};

const memorySamples = [];
function sampleMemory() {
  if (!SERVER_PID) return;
  try {
    const rssKb = parseInt(execSync(`ps -o rss= -p ${SERVER_PID}`).toString().trim(), 10);
    memorySamples.push({ t: Date.now(), rssMb: rssKb / 1024 });
  } catch {
    // 프로세스가 이미 종료된 경우 등은 무시
  }
}

function fakeFrameBase64(sizeBytes) {
  return Buffer.alloc(sizeBytes, 1).toString('base64');
}

function runSession(user, index) {
  return new Promise((resolve) => {
    const sessionId = `loadtest-session-${index}-${Date.now()}`;
    const socket = io(`${WS_URL}/video`, {
      auth: { token: user.accessToken },
      transports: ['websocket'],
      reconnection: false,
      forceNew: true,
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

    socket.on('connect_error', () => {
      stats.connectFail += 1;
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
        aiProcessingEnabled: false, // 외부 AI 호출 경로는 이 부하 테스트 범위 밖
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
          frameData: fakeFrameBase64(20_000), // 대략 20KB 프레임
          sequenceNumber,
        });
        // audio-frame은 로컬에 실제 Google STT 자격증명이 없어 뺐다 — 보내면 매 프레임마다
        // 최대 31초짜리 재시도 체인이 쌓여 이 부하 테스트 자체가 의미 없어진다.
        // (별도로 발견: 이게 처리되지 않은 Promise rejection으로 서버 전체를 죽이던
        // 버그였고 main.ts에 전역 핸들러를 추가해 고쳤다 — 이제 죽지는 않지만, STT 키가
        // 없는 이 환경에서 오디오 프레임 부하까지 같이 재는 건 여전히 무의미하다.)
        if (SEND_AUDIO) {
          socket.emit('audio-frame', {
            sessionId,
            frameId: `a-${sequenceNumber}`,
            timestamp: Date.now(),
            audioData: fakeFrameBase64(2_000),
            sequenceNumber,
          });
        }
      }, FRAME_INTERVAL_MS);

      setTimeout(() => {
        socket.emit('stop-video-stream', { sessionId, userId: user.userId });
      }, SESSION_DURATION_MS);
    });

    socket.on('video-stream-error', (payload) => {
      const message = String(payload?.error || '');
      if (message.includes('대기열') || message.includes('사용량')) {
        stats.streamQueued += 1;
      } else {
        stats.streamRejected += 1;
      }
      finish();
    });

    socket.on('video-frame-error', () => {
      stats.frameErrors += 1;
    });
    socket.on('audio-frame-error', () => {
      stats.frameErrors += 1;
    });

    socket.on('video-stream-stopped', () => {
      stats.stoppedCleanly += 1;
      finish();
    });

    // 안전장치: 세션 지속시간 + 여유시간 안에 정상 종료 응답이 안 오면 강제로 정리
    setTimeout(finish, SESSION_DURATION_MS + 5000);
  });
}

async function main() {
  console.log(
    `영상 소켓 부하 테스트 시작: 목표 세션 ${TARGET_SESSIONS}개, 램프업 간격 ${RAMP_INTERVAL_MS}ms, 세션 지속시간 ${SESSION_DURATION_MS}ms`,
  );

  const memoryInterval = SERVER_PID ? setInterval(sampleMemory, 2000) : null;
  sampleMemory();

  const sessions = [];
  for (let i = 0; i < TARGET_SESSIONS; i++) {
    const user = users[i % users.length];
    sessions.push(runSession(user, i));
    await new Promise((r) => setTimeout(r, RAMP_INTERVAL_MS));
  }

  await Promise.all(sessions);
  sampleMemory();
  if (memoryInterval) clearInterval(memoryInterval);

  console.log('\n=== 결과 ===');
  console.table(stats);

  if (memorySamples.length > 1) {
    const first = memorySamples[0].rssMb;
    const last = memorySamples[memorySamples.length - 1].rssMb;
    const peak = Math.max(...memorySamples.map((s) => s.rssMb));
    console.log(
      `서버 프로세스 메모리(RSS): 시작 ${first.toFixed(1)}MB -> 종료 ${last.toFixed(1)}MB (최고 ${peak.toFixed(1)}MB, 증가량 ${(last - first).toFixed(1)}MB)`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
