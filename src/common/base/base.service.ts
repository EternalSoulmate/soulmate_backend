import { Logger, NotFoundException } from '@nestjs/common';
import { IBaseService } from '../interfaces/base-service.interface';

/**
 * Base Service
 * 모든 서비스의 기본 클래스로 사용
 * 공통 기능: 로깅, 에러 핸들링, 검증 로직
 */
export abstract class BaseService<T> implements IBaseService<T> {
  protected readonly logger: Logger;

  constructor(serviceName: string) {
    this.logger = new Logger(serviceName);
  }

  /**
   * ID로 엔티티 조회
   */
  abstract findById(id: string | number): Promise<T | null>;

  /**
   * 모든 엔티티 조회
   */
  abstract findAll(): Promise<T[]>;

  /**
   * 엔티티 생성
   */
  abstract create(data: unknown): Promise<T>;

  /**
   * 엔티티 업데이트
   */
  abstract update(id: string | number, data: unknown): Promise<T>;

  /**
   * 엔티티 삭제
   */
  abstract delete(id: string | number): Promise<void>;

  /**
   * 엔티티 존재 여부 확인 및 예외 발생
   */
  protected async ensureExists(
    entity: T | null,
    id: string | number,
    entityName: string = 'Entity',
  ): Promise<T> {
    if (!entity) {
      this.logger.warn(`${entityName} not found with id: ${id}`);
      throw new NotFoundException(`${entityName} with id ${id} not found`);
    }
    return entity;
  }

  /**
   * 로깅 헬퍼 메서드
   */
  protected logInfo(message: string, context?: unknown): void {
    this.logger.log(message, context);
  }

  protected logError(message: string, error?: unknown): void {
    this.logger.error(message, error);
  }

  protected logWarn(message: string, context?: unknown): void {
    this.logger.warn(message, context);
  }

  protected logDebug(message: string, context?: unknown): void {
    this.logger.debug(message, context);
  }
}
