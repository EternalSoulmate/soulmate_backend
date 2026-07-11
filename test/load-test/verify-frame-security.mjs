// video-frame / audio-frame의 무결성/서명/재전송 방지 검증을 실제 서버에 대고 확인한다.
// 참고: 보안 검증에 걸린 프레임은 서버가 클라이언트에게 별도 에러 이벤트를 보내지
// 않고 조용히 버린다(video-frame-error/audio-frame-error는 processVideoFrame/
// processAudioFrame 내부 예외에만 쓰이고, 검증 실패는 그냥 return이라 이 이벤트가
// 안 뜬다). 그래서 여기서는 서버 로그 파일에 찍히는 검증 실패 메시지로 판정한다.
//
// 실행: HMAC_SECRET_KEY=<서버와 동일한 값> LOAD_TEST_SERVER_LOG=<로그파일경로> \
//       node test/load-test/verify-frame-security.mjs
import { readFileSync } from 'fs';
import { createHash, createHmac, randomBytes } from 'crypto';
import { io } from 'socket.io-client';

const WS_URL = process.env.LOAD_TEST_WS_URL || 'http://127.0.0.1:3996';
const HMAC_SECRET_KEY = process.env.HMAC_SECRET_KEY;
const LOG_PATH = process.env.LOAD_TEST_SERVER_LOG;
if (!HMAC_SECRET_KEY || !LOG_PATH) {
  console.error('HMAC_SECRET_KEY, LOAD_TEST_SERVER_LOG 환경변수가 둘 다 필요합니다.');
  process.exit(1);
}

function decodeJwtPayload(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}
function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}
function sign({ sessionId, frameId, sequenceNumber }, timestamp, nonce) {
  const payloadString = JSON.stringify({ sessionId, frameId, sequenceNumber });
  return createHmac('sha256', HMAC_SECRET_KEY).update(`${timestamp}:${nonce}:${payloadString}`).digest('hex');
}
function readNewLogContent(sinceByteOffset) {
  // 문자열로 먼저 디코딩한 뒤 slice하면 한글 등 멀티바이트 문자 때문에 "바이트
  // 오프셋"과 "문자열 인덱스"가 어긋난다 — Buffer 상태에서 바이트 단위로 먼저
  // 자르고 나서 디코딩해야 한다.
  const buf = readFileSync(LOG_PATH);
  return buf.subarray(sinceByteOffset).toString('utf8');
}
function logSizeBytes() {
  return readFileSync(LOG_PATH).length;
}
async function waitAndCheckLog(sinceByteOffset, expectedSubstring, { expectPresent }) {
  await new Promise((r) => setTimeout(r, 800));
  const newContent = readNewLogContent(sinceByteOffset);
  const found = newContent.includes(expectedSubstring);
  if (expectPresent && !found) throw new Error(`로그에서 기대한 메시지를 못 찾음: "${expectedSubstring}"`);
  if (!expectPresent && found) throw new Error(`로그에 있으면 안 되는 메시지가 있음: "${expectedSubstring}"`);
  return found;
}

const users = JSON.parse(readFileSync(new URL('./users.json', import.meta.url))).map((u) => ({
  ...u,
  userId: decodeJwtPayload(u.accessToken).id,
}));
const user = users[0];

function connect() {
  return new Promise((resolve, reject) => {
    const socket = io(`${WS_URL}/video`, { auth: { token: user.accessToken }, transports: ['websocket'], reconnection: false, forceNew: true });
    socket.on('connect_error', reject);
    socket.on('connection-established', () => resolve(socket));
  });
}
function startStream(socket, sessionId) {
  return new Promise((resolve, reject) => {
    socket.once('video-stream-started', resolve);
    socket.once('video-stream-error', (p) => reject(new Error(p.error)));
    socket.emit('start-video-stream', {
      sessionId, userId: user.userId,
      quality: { width: 640, height: 480, frameRate: 30, bitrate: 1_000_000 },
      aiProcessingEnabled: false,
    });
  });
}

async function main() {
  const sessionId = `verify-sec-${Date.now()}`;
  const socket = await connect();
  await startStream(socket, sessionId);
  console.log(`세션 시작: ${sessionId}\n`);

  const mediaBytes = Buffer.from('frame-bytes-for-security-check');
  const mediaData = mediaBytes.toString('base64');
  const fileHash = sha256Hex(mediaBytes);

  for (const kind of ['video', 'audio']) {
    console.log(`--- ${kind}-frame ---`);
    const eventName = `${kind}-frame`;
    const dataField = kind === 'video' ? 'frameData' : 'audioData';
    // video-frame 무결성/서명 체크는 원래 영어 로그, audio-frame은 이번에 새로 단
    // 한글 로그라 문구가 다르다 — 검증 실패 여부는 동일한 정책으로 잘 걸러진다.
    const integrityMsg = kind === 'video' ? 'File integrity check failed' : '무결성 검증 실패';
    const signatureMsg = kind === 'video' ? 'Signature verification failed' : '서명 검증 실패';

    // 1) 변조된 fileHash -> 무결성 검증 실패 로그가 있어야 함
    {
      const offset = logSizeBytes();
      const timestamp = Date.now();
      const nonce = randomBytes(16).toString('hex');
      const frameId = `${kind}-tampered`;
      const signature = sign({ sessionId, frameId, sequenceNumber: 1 }, timestamp, nonce);
      socket.emit(eventName, { sessionId, frameId, timestamp, [dataField]: mediaData, sequenceNumber: 1, fileHash: 'not-the-real-hash', signature, nonce });
      await waitAndCheckLog(offset, integrityMsg, { expectPresent: true });
      console.log('[1] 변조된 fileHash -> 무결성 검증 실패 로그 확인 ✅');
    }

    // 2) 위조된 signature -> 서명 검증 실패 로그
    {
      const offset = logSizeBytes();
      const timestamp = Date.now();
      const nonce = randomBytes(16).toString('hex');
      const frameId = `${kind}-forged`;
      socket.emit(eventName, { sessionId, frameId, timestamp, [dataField]: mediaData, sequenceNumber: 2, fileHash, signature: 'deadbeef'.repeat(8), nonce });
      await waitAndCheckLog(offset, signatureMsg, { expectPresent: true });
      console.log('[2] 위조된 signature -> 서명 검증 실패 로그 확인 ✅');
    }

    // 3) 오래된 timestamp -> stale 로그
    {
      const offset = logSizeBytes();
      const staleTimestamp = Date.now() - 5 * 60 * 1000;
      const nonce = randomBytes(16).toString('hex');
      const frameId = `${kind}-stale`;
      const signature = sign({ sessionId, frameId, sequenceNumber: 3 }, staleTimestamp, nonce);
      socket.emit(eventName, { sessionId, frameId, timestamp: staleTimestamp, [dataField]: mediaData, sequenceNumber: 3, fileHash, signature, nonce });
      await waitAndCheckLog(offset, '오래된 timestamp', { expectPresent: true });
      console.log('[3] 오래된 timestamp -> 재전송 의심 로그 확인 ✅');
    }

    // 4) 정상 서명 -> 아무 검증 실패 로그도 없어야 함, 그리고 같은 nonce 재전송하면 재전송 로그
    {
      const offset = logSizeBytes();
      const timestamp = Date.now();
      const nonce = randomBytes(16).toString('hex');
      const frameId = `${kind}-valid`;
      const signature = sign({ sessionId, frameId, sequenceNumber: 4 }, timestamp, nonce);
      const frame = { sessionId, frameId, timestamp, [dataField]: mediaData, sequenceNumber: 4, fileHash, signature, nonce };
      socket.emit(eventName, frame);
      await waitAndCheckLog(offset, '검증 실패', { expectPresent: false });
      console.log('[4] 정상 서명 프레임 -> 검증 실패 로그 없음 확인 ✅');

      const replayOffset = logSizeBytes();
      socket.emit(eventName, frame); // 동일 nonce 재전송
      await waitAndCheckLog(replayOffset, '이미 사용된 nonce', { expectPresent: true });
      console.log('[5] 동일 nonce 재전송 -> 재전송 공격 의심 로그 확인 ✅');
    }
    console.log('');
  }

  socket.emit('stop-video-stream', { sessionId, userId: user.userId });
  socket.disconnect();
  console.log('🎉 video-frame / audio-frame 보안 검증 동등성 확인 완료 (둘 다 동일하게 동작)');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ 검증 실패:', err.message);
    process.exit(1);
  });
