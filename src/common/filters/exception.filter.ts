import {
  Catch,
  ArgumentsHost,
  HttpStatus,
  HttpException,
} from "@nestjs/common";
import { Request, Response } from "express";
import { QueryFailedError } from "typeorm";
import { AuthException } from "../../auth/common/auth.exception";

enum PostgresErrorCode {
  ALREADY_EXIST = "23505",
}

interface ErrorResponse {
  code: number;
  timestamp: Date;
  path: string;
  method: string;
  message: string;
  error: string;
  details?: {
    name: string;
    stack?: string;
  };
}

@Catch()
export class ExceptionsFilter {
  public catch(exception: unknown, host: ArgumentsHost): void {
    let message = "UNKNOWN ERROR";
    let errorName = "InternalServerError";

    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();
    const statusCode = this.getHttpStatus(exception);
    const datetime = new Date();

    if (exception instanceof HttpException) {
      const exceptionResponse = exception.getResponse();
      errorName = exception.constructor.name;

      if (typeof exceptionResponse === "string") {
        message = exceptionResponse;
      } else if (
        typeof exceptionResponse === "object" &&
        exceptionResponse !== null &&
        "message" in exceptionResponse
      ) {
        const responseMessage = (
          exceptionResponse as { message: string | string[] }
        ).message;
        message = Array.isArray(responseMessage)
          ? responseMessage[0]
          : responseMessage;
      }
    }

    if (exception instanceof QueryFailedError) {
      errorName = "DatabaseError";
      if (exception.driverError?.code === PostgresErrorCode.ALREADY_EXIST) {
        message = "이미 존재하는 리소스입니다.";
      } else {
        message = "데이터베이스 오류가 발생했습니다.";
      }
    }

    if (exception instanceof AuthException) {
      errorName = exception.constructor.name;
    }

    const stack =
      exception instanceof Error ? exception.stack : "Missing Error Stack";

    if (process.env.NODE_ENV !== "production") {
      console.error(`[${errorName}] ${message}`);
      console.error(stack);
    }

    const errorResponse: ErrorResponse = {
      code: statusCode,
      timestamp: datetime,
      path: req.url,
      method: req.method,
      message,
      error: errorName,
    };

    if (process.env.NODE_ENV !== "production" && exception instanceof Error) {
      errorResponse.details = {
        name: exception.name,
        stack: exception.stack?.split("\n").slice(0, 5).join("\n"),
      };
    }

    res.status(statusCode).json(errorResponse);
  }

  private getHttpStatus(exception: unknown): HttpStatus {
    if (
      exception instanceof QueryFailedError &&
      exception.driverError?.code === PostgresErrorCode.ALREADY_EXIST
    ) {
      return HttpStatus.CONFLICT;
    }

    if (exception instanceof HttpException) {
      return exception.getStatus();
    }

    return HttpStatus.INTERNAL_SERVER_ERROR;
  }
}
