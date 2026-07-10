import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { HttpExceptionResponseDto } from '../dto/httpExceptionResponse.dto';

enum PostgresErrorCode {
  UNIQUE_VIOLATION = '23505',
}

/**
 * 전역 예외 필터. 모든 예외(HttpException뿐 아니라 TypeORM/Postgres 에러,
 * 예상치 못한 런타임 에러까지)를 여기서 하나의 응답 스키마로 정규화한다.
 * 이전에는 HttpException만 잡는 필터와, 모든 예외를 잡지만 응답 스키마가
 * 다른 필터가 동시에 전역 등록되어 있어 실제로 어느 쪽이 응답을 만드는지
 * 코드만 봐서는 알 수 없었다 — 하나로 통합해 이 모호함을 제거했다.
 */
@Catch()
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, message, errorCode } = this.resolve(exception);

    if (status >= 500) {
      this.logger.error(
        `Server error: ${message}`,
        exception instanceof Error ? exception.stack : undefined,
      );
    } else if (status >= 400) {
      this.logger.warn(`Client error: ${message}`);
    }

    response.status(status).json({
      success: false,
      message,
      errorCode,
      statusCode: status,
      data: null,
      timestamp: new Date().toISOString(),
    });
  }

  private resolve(exception: unknown): {
    status: number;
    message: string;
    errorCode: string;
  } {
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const exceptionResponse = exception.getResponse();

      if (typeof exceptionResponse === 'string') {
        return { status, message: exceptionResponse, errorCode: 'ERROR' };
      }

      const responseObj = exceptionResponse as HttpExceptionResponseDto;
      return {
        status,
        message: responseObj.message ?? '알 수 없는 서버 오류입니다.',
        errorCode: responseObj.errorCode ?? 'ERROR',
      };
    }

    if (exception instanceof QueryFailedError) {
      const driverCode = (exception as QueryFailedError & { driverError?: { code?: string } })
        .driverError?.code;

      if (driverCode === PostgresErrorCode.UNIQUE_VIOLATION) {
        return {
          status: HttpStatus.CONFLICT,
          message: '이미 존재하는 리소스입니다.',
          errorCode: 'RESOURCE_CONFLICT',
        };
      }

      return {
        status: HttpStatus.INTERNAL_SERVER_ERROR,
        message: '데이터베이스 오류가 발생했습니다.',
        errorCode: 'DATABASE_ERROR',
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      message: '알 수 없는 서버 오류입니다.',
      errorCode: 'ERROR',
    };
  }
}
