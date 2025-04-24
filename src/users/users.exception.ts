import { BadRequestException } from "@nestjs/common";

export class UserAlreadyExistsException extends BadRequestException {
  constructor() {
    super("이미 존재하는 이메일입니다.");
  }
}

export class NotGetProviderException extends BadRequestException {
  constructor() {
    super("provider를 제공해야 합니다.");
  }
}
