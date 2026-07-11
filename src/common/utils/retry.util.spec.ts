import { retryWithBackoff } from './retry.util';

describe('retryWithBackoff', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('returns the result on the first successful attempt without waiting', async () => {
    const fn = jest.fn().mockResolvedValue('ok');

    const result = await retryWithBackoff(fn, { maxAttempts: 3, delayMs: () => 1000 });

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith(1);
  });

  it('retries with the configured delay and succeeds on a later attempt', async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(new Error('transient'))
      .mockResolvedValueOnce('ok');
    const onRetry = jest.fn();

    const resultPromise = retryWithBackoff(fn, { maxAttempts: 3, delayMs: (attempt) => attempt * 1000, onRetry });
    await jest.advanceTimersByTimeAsync(1000);
    const result = await resultPromise;

    expect(result).toBe('ok');
    expect(fn).toHaveBeenCalledTimes(2);
    expect(fn).toHaveBeenNthCalledWith(2, 2);
    expect(onRetry).toHaveBeenCalledWith(1, expect.any(Error));
  });

  it('throws the last error once maxAttempts is exhausted', async () => {
    const finalError = new Error('always fails');
    const fn = jest.fn().mockRejectedValue(finalError);

    const resultPromise = retryWithBackoff(fn, { maxAttempts: 3, delayMs: () => 100 }).catch((e) => e);
    await jest.advanceTimersByTimeAsync(100);
    await jest.advanceTimersByTimeAsync(100);
    const result = await resultPromise;

    expect(result).toBe(finalError);
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('does not call onRetry when maxAttempts is 1 (no retries possible)', async () => {
    const fn = jest.fn().mockRejectedValue(new Error('fails once'));
    const onRetry = jest.fn();

    await expect(retryWithBackoff(fn, { maxAttempts: 1, delayMs: () => 100, onRetry })).rejects.toThrow('fails once');
    expect(onRetry).not.toHaveBeenCalled();
    expect(fn).toHaveBeenCalledTimes(1);
  });
});
