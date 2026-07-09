import { HttpException, HttpStatus } from '@nestjs/common';

/**
 * Base Exception
 * 모든 커스텀 예외의 기본 클래스
 */
export abstract class BaseException extends HttpException {
  constructor(
    message: string,
    status: HttpStatus = HttpStatus.INTERNAL_SERVER_ERROR,
    errorCode?: string,
  ) {
    super(
      {
        success: false,
        message,
        errorCode: errorCode || status.toString(),
        timestamp: new Date().toISOString(),
      },
      status,
    );
  }
}

/**
 * Not Found Exception
 * 리소스를 찾을 수 없을 때 사용
 */
export class ResourceNotFoundException extends BaseException {
  constructor(resource: string = 'Resource', id?: string | number) {
    const message = id
      ? `${resource} with id ${id} not found`
      : `${resource} not found`;
    super(message, HttpStatus.NOT_FOUND, 'RESOURCE_NOT_FOUND');
  }
}

/**
 * Conflict Exception
 * 리소스 충돌 시 사용 (중복 등)
 */
export class ResourceConflictException extends BaseException {
  constructor(resource: string, reason: string = 'already exists') {
    super(
      `${resource} ${reason}`,
      HttpStatus.CONFLICT,
      'RESOURCE_CONFLICT',
    );
  }
}

/**
 * Validation Exception
 * 데이터 검증 실패 시 사용
 */
export class ValidationException extends BaseException {
  constructor(message: string = 'Validation failed') {
    super(message, HttpStatus.BAD_REQUEST, 'VALIDATION_ERROR');
  }
}

/**
 * Unauthorized Exception
 * 인증 실패 시 사용
 */
export class UnauthorizedAccessException extends BaseException {
  constructor(message: string = 'Unauthorized access') {
    super(message, HttpStatus.UNAUTHORIZED, 'UNAUTHORIZED');
  }
}
