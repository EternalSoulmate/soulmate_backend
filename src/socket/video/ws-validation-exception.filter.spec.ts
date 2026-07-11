import { ArgumentsHost } from '@nestjs/common';
import { WsException } from '@nestjs/websockets';
import { WsValidationExceptionFilter } from './ws-validation-exception.filter';

describe('WsValidationExceptionFilter', () => {
  it('emits a validation-error event with the exception message to the offending client', () => {
    const filter = new WsValidationExceptionFilter();
    const emit = jest.fn();
    const client = { id: 'socket-1', emit };
    const host = {
      switchToWs: () => ({
        getClient: () => client,
      }),
    } as unknown as ArgumentsHost;
    const exception = new WsException('sessionId must be a string');

    filter.catch(exception, host);

    expect(emit).toHaveBeenCalledWith('validation-error', expect.objectContaining({
      error: 'sessionId must be a string',
      timestamp: expect.any(Number),
    }));
  });
});
