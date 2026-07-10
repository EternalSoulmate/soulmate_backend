import { LogMethod } from './log.decorator';

describe('LogMethod', () => {
  class Sample {
    @LogMethod()
    async succeed(value: number): Promise<number> {
      return value * 2;
    }

    @LogMethod()
    async fail(): Promise<never> {
      throw new Error('boom');
    }
  }

  it('wraps the method and still returns its original resolved value', async () => {
    const sample = new Sample();

    const result = await sample.succeed(21);

    expect(result).toBe(42);
  });

  it('preserves `this` binding inside the wrapped method', async () => {
    class Counter {
      value = 10;

      @LogMethod()
      async getValue(): Promise<number> {
        return this.value;
      }
    }

    const counter = new Counter();

    await expect(counter.getValue()).resolves.toBe(10);
  });

  it('re-throws the original error when the wrapped method rejects', async () => {
    const sample = new Sample();

    await expect(sample.fail()).rejects.toThrow('boom');
  });
});
