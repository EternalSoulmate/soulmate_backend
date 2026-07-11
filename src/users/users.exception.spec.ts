import { HttpStatus } from '@nestjs/common';
import { BaseException } from '../common/exceptions/base.exception';
import { NotGetProviderException } from './users.exception';

describe('users.exception', () => {
  it('NotGetProviderException extends BaseException with a specific errorCode', () => {
    const exception = new NotGetProviderException();
    expect(exception).toBeInstanceOf(BaseException);
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    const response = exception.getResponse() as { success: boolean; errorCode: string; message: string };
    expect(response).toMatchObject({
      success: false,
      errorCode: 'PROVIDER_REQUIRED',
      message: 'provider를 제공해야 합니다.',
    });
  });
});
