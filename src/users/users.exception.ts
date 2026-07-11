import { HttpStatus } from '@nestjs/common';
import { BaseException } from '../common/exceptions/base.exception';

export class NotGetProviderException extends BaseException {
  constructor() {
    super('provider를 제공해야 합니다.', HttpStatus.BAD_REQUEST, 'PROVIDER_REQUIRED');
  }
}
