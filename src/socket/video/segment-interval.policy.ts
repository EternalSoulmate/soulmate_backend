import { Injectable, Logger } from '@nestjs/common';
import { getIntEnv } from '../../common/config/env.util';

/**
 * 최근 세그먼트 업로드 왕복 지연시간(latency) 이력을 세션별로 추적하고,
 * 그 평균값을 기준으로 다음 세그먼트 업로드 인터벌을 계산하는 정책.
 * VideoService.adjustSegmentInterval이 하던 "지연시간 기록 + 인터벌 결정" 로직을
 * 분리해, 인터벌 결정 규칙만 독립적으로 테스트/교체할 수 있게 한다(Strategy 패턴).
 * 실제 타이머(setInterval) 소유권은 세션 정리 로직과 얽혀있어 VideoService에 남긴다.
 */
@Injectable()
export class SegmentIntervalPolicy {
  private readonly logger = new Logger(SegmentIntervalPolicy.name);

  private readonly latencyHistory = new Map<string, number[]>();

  readonly minIntervalMs = getIntEnv('MIN_SEGMENT_INTERVAL_MS', 1000); // 1 second

  readonly maxIntervalMs = getIntEnv('MAX_SEGMENT_INTERVAL_MS', 10000); // 10 seconds

  readonly defaultIntervalMs = getIntEnv('VIDEO_SEGMENT_UPLOAD_INTERVAL_MS', 5000);

  private readonly sampleSize = 10; // Number of samples to consider

  initSession(sessionId: string): void {
    this.latencyHistory.set(sessionId, []);
  }

  clearSession(sessionId: string): void {
    this.latencyHistory.delete(sessionId);
  }

  /**
   * latencyMs를 이력에 기록하고, 최근 표본 평균을 기준으로 다음 인터벌(ms)을 계산해 반환한다.
   */
  recordLatencyAndComputeInterval(sessionId: string, latencyMs: number): number {
    const latencies = this.latencyHistory.get(sessionId) || [];
    latencies.push(latencyMs);

    if (latencies.length > this.sampleSize) {
      latencies.shift();
    }
    this.latencyHistory.set(sessionId, latencies);

    const avgLatency = latencies.reduce((sum, lat) => sum + lat, 0) / latencies.length;
    const interval = this.computeIntervalForLatency(avgLatency);

    this.logger.debug(`세션 ${sessionId} 평균 지연시간 ${avgLatency}ms -> 인터벌 ${interval}ms`);
    return interval;
  }

  private computeIntervalForLatency(avgLatencyMs: number): number {
    if (avgLatencyMs < 500) {
      return this.minIntervalMs; // Good network: use minimum interval
    }
    if (avgLatencyMs < 2000) {
      return this.defaultIntervalMs; // Moderate network: use default interval
    }
    if (avgLatencyMs < 5000) {
      // Slow network: increase interval
      return Math.min(this.defaultIntervalMs * 1.5, this.maxIntervalMs);
    }
    return this.maxIntervalMs; // Very slow network: use maximum interval
  }
}
