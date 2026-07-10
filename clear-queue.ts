// clear-queue.ts
import Queue from 'bull';
import * as dotenv from 'dotenv';
import * as path from 'path';

dotenv.config({ path: path.resolve(__dirname, '.env') });

const redisPassword = process.env.REDIS_PASSWORD || 'redis_password';
const redisHost = process.env.REDIS_HOST || 'redis';
const redisPort = parseInt(process.env.REDIS_PORT || '6379', 10);

async function clearQueue() {
  const videoQueue = new Queue('video-processing', {
    redis: {
      host: redisHost,
      port: redisPort,
      password: redisPassword,
    },
  });

  try {
    const jobCounts = await videoQueue.getJobCounts();
    console.log('[Queue Clear] Clearing \'video-processing\' queue. Current job counts:', jobCounts);

    await videoQueue.empty(); // 모든 작업 삭제
    await videoQueue.clean(0, 'completed'); // 완료된 작업 정리
    await videoQueue.clean(0, 'failed'); // 실패한 작업 정리
    await videoQueue.clean(0, 'delayed'); // 지연된 작업 정리
    await videoQueue.clean(0, 'active'); // 활성 작업 정리
    await videoQueue.clean(0, 'wait'); // 대기 중인 작업 정리

    const newJobCounts = await videoQueue.getJobCounts();
    console.log('[Queue Clear] \'video-processing\' queue cleared. New job counts:', newJobCounts);
  } catch (error) {
    console.error('[Queue Clear] Error clearing queue:', error);
  } finally {
    await videoQueue.close();
  }
}

clearQueue().catch((error) => {
  console.error('Failed to run queue clear script:', error);
  process.exit(1);
});
