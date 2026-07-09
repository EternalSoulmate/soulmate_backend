import { Logger } from '@nestjs/common';

/**
 * 메서드 실행 로깅 데코레이터
 * 메서드 호출 시간, 인자, 결과를 자동으로 로깅
 */
export function LogMethod() {
  return function (
    target: object,
    propertyKey: string,
    descriptor: PropertyDescriptor,
  ) {
    const originalMethod = descriptor.value;
    const logger = new Logger(target.constructor.name);

    descriptor.value = async function (...args: unknown[]) {
      const startTime = Date.now();
      logger.debug(`[${propertyKey}] Started with args: ${JSON.stringify(args)}`);

      try {
        const result = await originalMethod.apply(this, args);
        const duration = Date.now() - startTime;
        logger.debug(`[${propertyKey}] Completed in ${duration}ms`);
        return result;
      } catch (error) {
        const duration = Date.now() - startTime;
        logger.error(`[${propertyKey}] Failed after ${duration}ms`, error);
        throw error;
      }
    };

    return descriptor;
  };
}
