import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { HttpExceptionResponseDto } from '../dto/httpExceptionResponse.dto';

@Catch(HttpException)
export class HttpErrorFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpErrorFilter.name);

  catch(exception: HttpException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const exceptionResponse = exception.getResponse();
    
    let message: string;
    let errorCode: string;
    
    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
      errorCode = 'ERROR';
    } else {
      const responseObj = exceptionResponse as HttpExceptionResponseDto;
      message = responseObj.message ?? '알 수 없는 서버 오류입니다.';
      errorCode = responseObj.errorCode ?? 'ERROR';
    }

    // Log error for debugging (except in production for sensitive errors)
    if (status >= 500) {
      this.logger.error(`Server error: ${message}`, exception.stack);
    } else if (status >= 400) {
      this.logger.warn(`Client error: ${message}`);
    }

    response.status(status).json({
      success: false,
      message: message,
      errorCode: errorCode,
      statusCode: status,
      data: null,
      timestamp: new Date().toISOString(),
    });
  }
}
