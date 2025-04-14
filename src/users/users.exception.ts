import { BadRequestException } from "@nestjs/common";

export class UserAlreadyExistsException extends BadRequestException {
    constructor() {
        super('이미 존재하는 이메일입니다.');
    }
}