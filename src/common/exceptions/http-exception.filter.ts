import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
} from "@nestjs/common";
import { Response } from "express";

@Catch(HttpException)
export class HttpErrorFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();
    const status = exception.getStatus();
    const exceptionResponse = exception.getResponse();
    
    let message: string;
    let errorCode: string;
    
    if (typeof exceptionResponse === 'string') {
      message = exceptionResponse;
      errorCode = "ERROR";
    } else {
      const responseObj = exceptionResponse as any;
      message = responseObj.message ?? "알 수 없는 서버 오류입니다.";
      errorCode = responseObj.errorCode ?? "ERROR";
    }

    response.status(status).json({
      success: false,
      message: message,
      errorCode: errorCode,
      statusCode: status,
      data: null,
    });
  }
}
