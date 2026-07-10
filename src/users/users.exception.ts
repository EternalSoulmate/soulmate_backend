import { BadRequestException } from '@nestjs/common';

export class NotGetProviderException extends BadRequestException {
  constructor() {
    super('provider를 제공해야 합니다.');
  }
}
