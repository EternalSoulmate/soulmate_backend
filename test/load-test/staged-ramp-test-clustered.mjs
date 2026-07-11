// ramp-worker.mjs를 여러 프로세스로 띄워서 부하 생성 자체를 CPU 코어에 분산시킨
// 버전. 단일 프로세스(staged-ramp-test.mjs)는 클라이언트 자체가 병목이 되는 걸
// 확인했기 때문에, 워커 풀로 나눠서 서버의 진짜 한계에 더 가깝게 접근해본다.
import { fork } from 'child_process';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const WORKER_PATH = join(__dirname, 'ramp-worker.mjs');

const SERVER_PID = process.env.LOAD_TEST_SERVER_PID;
const LEVELS = (process.env.LOAD_TEST_LEVELS || '5000,10000,15000').split(',').map(Number);
const WORKER_COUNT = parseInt(process.env.LOAD_TEST_WORKERS || '8', 10);

function memMB() {
  if (!SERVER_PID) return null;
  try {
    const rssKb = parseInt(execSync(`ps -o rss= -p ${SERVER_PID}`).toString().trim(), 10);
    return rssKb / 1024;
  } catch {
    return null;
  }
}

function forkWorker() {
  return new Promise((resolve) => {
    const worker = fork(WORKER_PATH, [], { env: process.env, stdio: ['inherit', 'inherit', 'inherit', 'ipc'] });
    worker.once('message', (msg) => {
      if (msg.type === 'ready') resolve(worker);
    });
  });
}

function runLevelOnWorkers(workers, level) {
  return new Promise((resolve) => {
    const perWorker = Math.ceil(level / workers.length);
    const results = [];
    let remaining = workers.length;

    workers.forEach((worker, idx) => {
      const startIndex = idx * perWorker;
      const count = Math.max(0, Math.min(perWorker, level - startIndex));
      if (count === 0) {
        remaining -= 1;
        if (remaining === 0) resolve(results);
        return;
      }
      const handler = (msg) => {
        if (msg.type === 'done' && msg.level === level) {
          worker.off('message', handler);
          results.push(msg);
          remaining -= 1;
          if (remaining === 0) resolve(results);
        }
      };
      worker.on('message', handler);
      worker.send({ type: 'run', level, startIndex, count });
    });
  });
}

function aggregate(results) {
  const total = { connectSuccess: 0, connectFail: 0, streamStarted: 0, streamFailed: 0, streamQueued: 0, stoppedCleanly: 0, reasons: {} };
  let maxWallMs = 0;
  for (const r of results) {
    total.connectSuccess += r.stats.connectSuccess;
    total.connectFail += r.stats.connectFail;
    total.streamStarted += r.stats.streamStarted;
    total.streamFailed += r.stats.streamFailed;
    total.streamQueued += r.stats.streamQueued;
    total.stoppedCleanly += r.stats.stoppedCleanly;
    for (const [reason, count] of Object.entries(r.stats.reasons)) {
      total.reasons[reason] = (total.reasons[reason] || 0) + count;
    }
    maxWallMs = Math.max(maxWallMs, r.wallMs);
  }
  return { total, maxWallMs };
}

async function main() {
  console.log(`워커 ${WORKER_COUNT}개 기동 중...`);
  const workers = [];
  for (let i = 0; i < WORKER_COUNT; i++) {
    workers.push(await forkWorker());
  }
  console.log(`워커 ${workers.length}개 준비 완료 (PID: ${workers.map((w) => w.pid).join(', ')})\n`);

  const summary = [];
  for (const level of LEVELS) {
    console.log(`=== ${level}개 동시 세션 시작 (워커 ${workers.length}개 분산) ===`);
    const memBefore = memMB();
    let memPeak = memBefore ?? 0;
    const memInterval = setInterval(() => {
      const m = memMB();
      if (m && m > memPeak) memPeak = m;
    }, 500);

    const results = await runLevelOnWorkers(workers, level);
    clearInterval(memInterval);
    const { total, maxWallMs } = aggregate(results);
    const memAfter = memMB();

    console.log(
      `연결 성공 ${total.connectSuccess}/${level} (${((total.connectSuccess / level) * 100).toFixed(1)}%), 실패 ${total.connectFail} | ` +
      `스트림 시작 ${total.streamStarted}, 실패 ${total.streamFailed}, 큐잉 ${total.streamQueued} | 정상종료 ${total.stoppedCleanly} | ` +
      `메모리 ${memBefore?.toFixed(0)}MB -> ${memAfter?.toFixed(0)}MB (최고 ${memPeak?.toFixed(0)}MB) | ${(maxWallMs / 1000).toFixed(1)}s`,
    );
    if (Object.keys(total.reasons).length > 0) {
      console.log(`  실패 사유: ${JSON.stringify(total.reasons)}`);
    }
    console.log('');

    summary.push({ level, ...total, memBefore, memAfter, memPeak, wallSec: (maxWallMs / 1000).toFixed(1) });
    await new Promise((r) => setTimeout(r, 3000));
  }

  console.log('\n=== 전체 요약 ===');
  console.table(
    summary.map((r) => ({
      level: r.level,
      connectOk: r.connectSuccess,
      successRate: `${((r.connectSuccess / r.level) * 100).toFixed(1)}%`,
      streamStarted: r.streamStarted,
      streamFailed: r.streamFailed,
      memBeforeMB: r.memBefore?.toFixed(0),
      memAfterMB: r.memAfter?.toFixed(0),
      memPeakMB: r.memPeak?.toFixed(0),
      wallSec: r.wallSec,
    })),
  );

  for (const w of workers) w.kill();
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ 실패:', err);
    process.exit(1);
  });
