export interface RetryOptions {
  maxAttempts: number;
  /** attempt(1-based)을 받아 다음 재시도까지 대기할 ms를 반환한다. */
  delayMs: (attempt: number) => number;
  onRetry?: (attempt: number, error: unknown) => void;
}

/**
 * fn(attempt)이 실패하면 delayMs(attempt)만큼 기다렸다가 재시도한다.
 * maxAttempts에 도달하면 마지막 에러를 그대로 throw한다.
 */
export async function retryWithBackoff<T>(
  fn: (attempt: number) => Promise<T>,
  options: RetryOptions,
  attempt = 1,
): Promise<T> {
  try {
    return await fn(attempt);
  } catch (error) {
    if (attempt >= options.maxAttempts) {
      throw error;
    }
    options.onRetry?.(attempt, error);
    await new Promise((resolve) => setTimeout(resolve, options.delayMs(attempt)));
    return retryWithBackoff(fn, options, attempt + 1);
  }
}
