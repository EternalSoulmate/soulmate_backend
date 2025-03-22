import { Catch, ArgumentsHost, HttpStatus, HttpException } from '@nestjs/common';
import { Request, Response } from 'express';
import { QueryFailedError } from 'typeorm';
import { AuthException } from '../../auth/common/auth.exception';

enum PostgresErrorCode {
  ALREADY_EXIST = '23505', // PostgreSQL 중복 키 에러 코드
}

interface ErrorResponse {
  code: number;
  timestamp: Date;
  path: string;
  method: string;
  message: string;
  error: string;
  details?: any;
}

// 모든 예외를 잡아서 처리하는 전역 필터
@Catch()
export class ExceptionsFilter {
  public catch(exception: unknown, host: ArgumentsHost): void {
    let message = 'UNKNOWN ERROR';
    let errorName = 'InternalServerError';

    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const statusCode = this.getHttpStatus(exception); // 예외로부터 HTTP 상태 코드 추출
    const datetime = new Date(); // 에러 발생 시간

    // 메시지가 단순 문자열이면 그대로 사용, 객체라면 'message' 속성 값 사용
    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();
      errorName = exception.constructor.name;
      
      if (typeof exceptionResponse === 'string') {
        message = exceptionResponse;
      } else if (typeof exceptionResponse === 'object' && exceptionResponse['message']) {
        message = Array.isArray(exceptionResponse['message']) 
          ? exceptionResponse['message'][0] 
          : exceptionResponse['message'];
      }
    }

    // TypeORM QueryFailedError 처리: 고유 키 중복 에러
    if (exception instanceof QueryFailedError) {
      errorName = 'DatabaseError';
      if (exception.driverError?.code === PostgresErrorCode.ALREADY_EXIST) {
        message = '이미 존재하는 리소스입니다.';
      } else {
        message = '데이터베이스 오류가 발생했습니다.';
      }
    }

    // AuthException 처리 - 이미 HttpException을 상속받아 위에서 처리됨
    if (exception instanceof AuthException) {
      errorName = exception.constructor.name;
    }

    // 에러 스택 추적 (에러 객체일 경우에만)
    const stack = exception instanceof Error ? exception.stack : 'Missing Error Stack';

    // 개발 환경에서는 콘솔에 에러 스택 출력
    if (process.env.NODE_ENV !== 'production') {
      console.error(`[${errorName}] ${message}`);
      console.error(stack);
    }

    // 클라이언트에 보낼 에러 응답 객체
    const errorResponse: ErrorResponse = {
      code: statusCode,
      timestamp: datetime,
      path: req.url,
      method: req.method,
      message, // 최종적으로 설정된 에러 메시지
      error: errorName,
    };

    // 개발 환경에서만 세부 정보 추가
    if (process.env.NODE_ENV !== 'production' && exception instanceof Error) {
      errorResponse.details = {
        name: exception.name,
        stack: exception.stack?.split('\n').slice(0, 5).join('\n') // 스택 첫 5줄만 노출
      };
    }

    res.status(statusCode).json(errorResponse);
  }

  // 예외로부터 적절한 HTTP 상태 코드를 결정하는 함수
  private getHttpStatus(exception: unknown): HttpStatus {
    // PostgreSQL 고유 키 중복 에러의 경우 409 Conflict 반환
    if (
      exception instanceof QueryFailedError && 
      exception.driverError?.code === PostgresErrorCode.ALREADY_EXIST
    ) {
      return HttpStatus.CONFLICT;
    }
    
    // HttpException의 경우 상태 코드 그대로 반환
    if (exception instanceof HttpException) {
      return exception.getStatus();
    }
    
    // 그 외의 경우 500 Internal Server Error
    return HttpStatus.INTERNAL_SERVER_ERROR;
  }
} 