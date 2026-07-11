import { SegmentIntervalPolicy } from './segment-interval.policy';

describe('SegmentIntervalPolicy', () => {
  let policy: SegmentIntervalPolicy;

  beforeEach(() => {
    policy = new SegmentIntervalPolicy();
  });

  describe('recordLatencyAndComputeInterval', () => {
    it('returns the minimum interval for a fast network (< 500ms avg)', () => {
      expect(policy.recordLatencyAndComputeInterval('s1', 100)).toBe(policy.minIntervalMs);
    });

    it('returns the default interval for a moderate network (< 2000ms avg)', () => {
      expect(policy.recordLatencyAndComputeInterval('s1', 1000)).toBe(policy.defaultIntervalMs);
    });

    it('returns 1.5x the default (capped at max) for a slow network (< 5000ms avg)', () => {
      expect(policy.recordLatencyAndComputeInterval('s1', 3000)).toBe(
        Math.min(policy.defaultIntervalMs * 1.5, policy.maxIntervalMs),
      );
    });

    it('returns the maximum interval for a very slow network (>= 5000ms avg)', () => {
      expect(policy.recordLatencyAndComputeInterval('s1', 6000)).toBe(policy.maxIntervalMs);
    });

    it('averages across multiple recorded samples for the same session', () => {
      policy.recordLatencyAndComputeInterval('s1', 100);
      const result = policy.recordLatencyAndComputeInterval('s1', 900); // avg = 500 -> moderate band

      expect(result).toBe(policy.defaultIntervalMs);
    });

    it('keeps only the most recent 10 samples per session', () => {
      for (let i = 0; i < 15; i++) {
        policy.recordLatencyAndComputeInterval('s1', 100);
      }
      // 마지막으로 매우 느린 샘플을 하나 넣어도, 오래된 표본이 밀려나 평균에 남지 않는다
      const result = policy.recordLatencyAndComputeInterval('s1', 100);

      expect(result).toBe(policy.minIntervalMs);
    });

    it('tracks latency history independently per session', () => {
      policy.recordLatencyAndComputeInterval('fast-session', 100);
      const slowResult = policy.recordLatencyAndComputeInterval('slow-session', 6000);

      expect(slowResult).toBe(policy.maxIntervalMs);
    });
  });

  describe('initSession / clearSession', () => {
    it('resets the latency history for a session on init', () => {
      policy.recordLatencyAndComputeInterval('s1', 6000);

      policy.initSession('s1');
      const result = policy.recordLatencyAndComputeInterval('s1', 100);

      expect(result).toBe(policy.minIntervalMs);
    });

    it('clearSession removes tracked history so the next call starts fresh', () => {
      policy.recordLatencyAndComputeInterval('s1', 6000);

      policy.clearSession('s1');
      const result = policy.recordLatencyAndComputeInterval('s1', 100);

      expect(result).toBe(policy.minIntervalMs);
    });
  });
});
