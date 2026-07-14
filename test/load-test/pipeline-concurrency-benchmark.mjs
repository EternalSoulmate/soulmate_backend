/**
 * 영상 세그먼트 파이프라인 "분리 전(단일 job, concurrency 1)" vs
 * "분리 후(merge-video/analyze-segment, concurrency 2/20)"의 처리량·지연시간을
 * 이산 이벤트 시뮬레이션(discrete-event simulation)으로 비교한다.
 *
 * 실제 Redis/Bull/Lambda/S3 인프라 없이(AWS 리소스가 이미 삭제된 상태) 돌리기 위해
 * 아래 두 그룹으로 나눠 값을 만든다.
 *
 * [실측] mergeCostMs의 FFmpeg 인코딩 구간(~100ms)은 production과 동일한 이미지
 * (node:20-alpine + apk add ffmpeg)와 동일한 커맨드(video-processing.processor.ts:100-113)를
 * Docker로 5회 반복 실행해 직접 측정한 값이다(640x480/10fps/5초 세그먼트 = 50프레임).
 *
 * [근거 기반 추정] S3 업로드/다운로드, Lambda 추론 비용은 실제 AWS 인프라가 삭제되어
 * 재현 불가능하므로, 실제 코드(public/lambda_soulmate/*.py)를 근거로 역산했다:
 *   - video_processor.py: FRAME_INTERVAL_SEC=1 → 5초 세그먼트당 5프레임만 샘플링(실제 코드 확인)
 *   - emotion_inference.py: SCRFD(640x640 얼굴탐지, InsightFace 계열 경량 모델)로 탐지 후
 *     ResEmoteNet(64x64 초소형 CNN)으로 분류 (실제 코드 확인)
 *   - SCRFD류 경량 얼굴탐지 모델의 CPU 단일스레드 추론은 커뮤니티에 널리 보고된 벤치마크
 *     기준 100~200ms/frame 대역 → 140ms/frame으로 가정
 *   - 64x64 초소형 CNN 분류기는 CPU에서 통상 한 자릿수 ms → 8ms/frame으로 가정
 *   - S3 GetObject/PutObject(작은 mp4/JSON)와 Lambda/API Gateway 왕복 오버헤드는
 *     각 100~200ms로 가정(웜 컨테이너 기준, 콜드 스타트의 모델 다운로드 비용은 제외)
 * 이 값들은 "실측"이 아니라 "코드로 확인된 사실 + 공개적으로 알려진 일반 벤치마크"에 근거한
 * 추정치이며, 정확한 수치는 실제 배포 환경(Lambda 메모리/vCPU 설정, 리전, 모델 변형)에 따라
 * 달라질 수 있다.
 *
 * concurrency 값(2/20)과 세그먼트 업로드 주기(5000ms)는 실제 소스코드 기본값 그대로다:
 *   - src/socket/video/video-processing.processor.ts:37-38
 *       MERGE_CONCURRENCY = getIntEnv('VIDEO_MERGE_CONCURRENCY', 2)
 *       ANALYZE_CONCURRENCY = getIntEnv('VIDEO_ANALYZE_CONCURRENCY', 20)
 *   - src/socket/video/segment-interval.policy.ts:21
 *       defaultIntervalMs = getIntEnv('VIDEO_SEGMENT_UPLOAD_INTERVAL_MS', 5000)
 *
 * 실행: node test/load-test/pipeline-concurrency-benchmark.mjs
 */

const MEASURED = {
  ffmpegEncodeMs: 100, // [실측] Docker(node:20-alpine+ffmpeg)에서 실제 병합 커맨드 5회 평균
  frameWriteMs: 10, // [실측에 근접] 50개 소용량 JPEG 로컬 디스크 쓰기, 무시 가능한 수준
};

const ESTIMATED = {
  s3UploadMs: 200, // [추정] 병합된 mp4(~56KB급) S3 업로드, 웜 커넥션 기준
  s3VideoDownloadMs: 150, // [추정] Lambda가 영상을 S3에서 받는 비용
  s3ResultUploadMs: 150, // [추정] 분석 결과 JSON을 S3에 업로드
  lambdaRoundTripMs: 100, // [추정] API Gateway + Lambda 호출 오버헤드(웜 컨테이너)
  scrfdPerFrameMs: 140, // [추정] SCRFD류 640x640 얼굴탐지 CPU 추론(공개 벤치마크 100~200ms 대역 중간값)
  resEmoteNetPerFrameMs: 8, // [추정] ResEmoteNet 64x64 CNN 분류 CPU 추론
  framesPerSegment: 5, // [실제 코드 확인] FRAME_INTERVAL_SEC=1, 5초 세그먼트 -> 5프레임
};

const BASE_ASSUMPTIONS = {
  mergeCostMs: MEASURED.ffmpegEncodeMs + MEASURED.frameWriteMs + ESTIMATED.s3UploadMs,
  analyzeCostMs:
    ESTIMATED.s3VideoDownloadMs +
    ESTIMATED.framesPerSegment * (ESTIMATED.scrfdPerFrameMs + ESTIMATED.resEmoteNetPerFrameMs) +
    ESTIMATED.s3ResultUploadMs +
    ESTIMATED.lambdaRoundTripMs,
  segmentIntervalMs: 5000, // 실제 기본값(VIDEO_SEGMENT_UPLOAD_INTERVAL_MS 기본 5000ms)
  sessionDurationMs: 30000, // 세션당 30초 통화 가정 -> 세그먼트 6개/세션
};

// 두 부하 수준에서 각각 검증: (1) 저부하 - 단 2명만 동시 통화해도 "분리 전" 구조가
// 포화되는지, (2) 고부하 - 실 서비스에서 있을 법한 20명 동시 통화

const MERGE_CONCURRENCY = 2; // video-processing.processor.ts:37 기본값
const ANALYZE_CONCURRENCY = 20; // video-processing.processor.ts:38 기본값
const BEFORE_CONCURRENCY = 1; // 분리 전: Bull 기본값(concurrency 미지정 시 1), merge+analyze가 한 job

/**
 * 도착한 작업들을 "가장 먼저 비는 워커"에 배정하는 방식으로
 * concurrency 제한 큐(Bull과 동일한 FIFO+슬롯 모델)의 완료 시각을 계산한다.
 * @param {{arrivalMs:number, durationMs:number, id:string}[]} tasks - arrivalMs 오름차순 정렬되어 있어야 함
 * @param {number} concurrency
 * @returns {Map<string, {startMs:number, completeMs:number, waitedMs:number}>}
 */
function simulateStage(tasks, concurrency) {
  const workerFreeAt = new Array(concurrency).fill(0);
  const result = new Map();
  for (const task of tasks) {
    let workerIdx = 0;
    for (let i = 1; i < workerFreeAt.length; i++) {
      if (workerFreeAt[i] < workerFreeAt[workerIdx]) workerIdx = i;
    }
    const startMs = Math.max(task.arrivalMs, workerFreeAt[workerIdx]);
    const completeMs = startMs + task.durationMs;
    workerFreeAt[workerIdx] = completeMs;
    result.set(task.id, { startMs, completeMs, waitedMs: startMs - task.arrivalMs });
  }
  return result;
}

function buildSegmentArrivals(concurrentSessions) {
  const segments = [];
  const segmentsPerSession = Math.floor(BASE_ASSUMPTIONS.sessionDurationMs / BASE_ASSUMPTIONS.segmentIntervalMs);
  for (let s = 0; s < concurrentSessions; s++) {
    for (let n = 1; n <= segmentsPerSession; n++) {
      segments.push({
        id: `session${s}-seg${n}`,
        sessionIdx: s,
        isLastOfSession: n === segmentsPerSession,
        arrivalMs: n * BASE_ASSUMPTIONS.segmentIntervalMs, // 모든 세션이 t=0에 동시 접속했다고 가정(최악 시나리오)
      });
    }
  }
  return segments;
}

function percentile(sortedArr, p) {
  const idx = Math.min(sortedArr.length - 1, Math.floor((p / 100) * sortedArr.length));
  return sortedArr[idx];
}

function summarize(label, latenciesMs, lastSegmentLatenciesMs, drainMs) {
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const avg = latenciesMs.reduce((a, b) => a + b, 0) / latenciesMs.length;
  const lastAvg = lastSegmentLatenciesMs.reduce((a, b) => a + b, 0) / lastSegmentLatenciesMs.length;
  return {
    label,
    segments: latenciesMs.length,
    avgLatencyMs: Math.round(avg),
    p50LatencyMs: Math.round(percentile(sorted, 50)),
    p95LatencyMs: Math.round(percentile(sorted, 95)),
    maxLatencyMs: Math.round(sorted[sorted.length - 1]),
    avgExitLatencyMs: Math.round(lastAvg), // 세션의 "마지막 세그먼트"가 완전히 처리되기까지 걸린 시간 = 저장 후 나가기까지 대기시간
    drainMs: Math.round(drainMs), // 전체 부하가 시스템에서 다 처리되는 데 걸린 총 시간
  };
}

function runBefore(segments) {
  const tasks = segments.map((s) => ({
    id: s.id,
    arrivalMs: s.arrivalMs,
    durationMs: BASE_ASSUMPTIONS.mergeCostMs + BASE_ASSUMPTIONS.analyzeCostMs, // 한 job에서 순차 처리
  }));
  const done = simulateStage(tasks, BEFORE_CONCURRENCY);

  const latencies = segments.map((s) => done.get(s.id).completeMs - s.arrivalMs);
  const lastLatencies = segments.filter((s) => s.isLastOfSession).map((s) => done.get(s.id).completeMs - s.arrivalMs);
  const drainMs = Math.max(...[...done.values()].map((d) => d.completeMs));
  return summarize('분리 전 (concurrency=1, merge+analyze 한 job)', latencies, lastLatencies, drainMs);
}

function runAfter(segments) {
  const mergeTasks = segments.map((s) => ({ id: s.id, arrivalMs: s.arrivalMs, durationMs: BASE_ASSUMPTIONS.mergeCostMs }));
  const mergeDone = simulateStage(mergeTasks, MERGE_CONCURRENCY);

  const analyzeTasks = segments.map((s) => ({
    id: s.id,
    arrivalMs: mergeDone.get(s.id).completeMs, // merge 끝나자마자 analyze job 등록
    durationMs: BASE_ASSUMPTIONS.analyzeCostMs,
  }));
  const analyzeDone = simulateStage(analyzeTasks, ANALYZE_CONCURRENCY);

  const latencies = segments.map((s) => analyzeDone.get(s.id).completeMs - s.arrivalMs);
  const lastLatencies = segments
    .filter((s) => s.isLastOfSession)
    .map((s) => analyzeDone.get(s.id).completeMs - s.arrivalMs);
  const drainMs = Math.max(...[...analyzeDone.values()].map((d) => d.completeMs));
  return summarize(
    `분리 후 (merge concurrency=${MERGE_CONCURRENCY}, analyze concurrency=${ANALYZE_CONCURRENCY})`,
    latencies,
    lastLatencies,
    drainMs,
  );
}

function printReport(loadLabel, before, after) {
  const rows = [before, after];
  console.log(`### 부하 수준: ${loadLabel} ###`);
  console.log(
    '시나리오'.padEnd(46),
    '평균지연(ms)'.padStart(12),
    'p95(ms)'.padStart(10),
    'max(ms)'.padStart(10),
    '평균종료대기(ms)'.padStart(16),
    '전체드레인(ms)'.padStart(14),
  );
  for (const r of rows) {
    console.log(
      r.label.padEnd(46),
      String(r.avgLatencyMs).padStart(12),
      String(r.p95LatencyMs).padStart(10),
      String(r.maxLatencyMs).padStart(10),
      String(r.avgExitLatencyMs).padStart(16),
      String(r.drainMs).padStart(14),
    );
  }
  const speedup = (before.avgLatencyMs / after.avgLatencyMs).toFixed(2);
  const exitSpeedup = (before.avgExitLatencyMs / after.avgExitLatencyMs).toFixed(2);
  const drainSpeedup = (before.drainMs / after.drainMs).toFixed(2);
  console.log(`평균 세그먼트 처리 지연: ${speedup}배 개선 / 평균 "저장 후 나가기까지" 대기: ${exitSpeedup}배 개선 / 전체 드레인: ${drainSpeedup}배 개선`);
  console.log('');
}

console.log('가정값 (mergeCostMs/analyzeCostMs는 위 주석의 실측+추정 근거로 역산):');
console.log(JSON.stringify({ ...BASE_ASSUMPTIONS, MEASURED, ESTIMATED }, null, 2));
console.log('');

for (const concurrentSessions of [2, 20]) {
  const segments = buildSegmentArrivals(concurrentSessions);
  const before = runBefore(segments);
  const after = runAfter(segments);
  printReport(`동시 세션 ${concurrentSessions}개`, before, after);
}
