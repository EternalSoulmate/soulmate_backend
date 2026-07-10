import { ArgumentsHost, Catch, Logger } from '@nestjs/common';
import { BaseWsExceptionFilter, WsException } from '@nestjs/websockets';
import { Socket } from 'socket.io';

/**
 * @UsePipes(new ValidationPipe())를 클래스 레벨로 건 게이트웨이는 핸들러 진입 전에
 * 파이프가 실행되므로, 검증 실패 예외는 각 핸들러의 try/catch를 거치지 않는다.
 * 기본 동작은 범용 `exception` 이벤트만 보내서 클라이언트가 기대하는
 * `video-stream-error`/`video-frame-error` 같은 이벤트를 영영 받지 못하게 되는데,
 * 이 필터는 그 대신 클라이언트가 항상 리스닝할 만한 `validation-error` 이벤트로
 * 명확한 메시지를 전달한다.
 */
@Catch(WsException)
export class WsValidationExceptionFilter extends BaseWsExceptionFilter {
  private readonly logger = new Logger(WsValidationExceptionFilter.name);

  catch(exception: WsException, host: ArgumentsHost): void {
    const client = host.switchToWs().getClient<Socket>();
    const message = exception.getError();

    this.logger.warn(`WS validation error for client ${client.id}: ${JSON.stringify(message)}`);

    client.emit('validation-error', {
      error: message,
      timestamp: Date.now(),
    });
  }
}
