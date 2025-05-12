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
    const { message, errorCode, statusCode } = exception.getResponse() as any;

    response.status(statusCode ?? 500).json({
      success: false,
      message: message ?? "알 수 없는 서버 오류입니다.",
      errorCode: errorCode ?? "INTERNAL_SERVER_ERROR",
      statusCode: statusCode ?? 500,
      data: null,
    });
  }
}
