import { HttpStatus } from '@nestjs/common';
import { BaseException } from '../common/exceptions/base.exception';

export class DiaryException extends BaseException {
  constructor(message: string, status: HttpStatus, errorCode: string) {
    super(message, status, errorCode);
  }
}

export class DiaryNotFoundException extends DiaryException {
  constructor() {
    super('일기를 찾을 수 없습니다.', HttpStatus.NOT_FOUND, 'DIARY_NOT_FOUND');
  }
}

export class DiaryAlreadyExistsSameDateException extends DiaryException {
  constructor() {
    super(
      '동일한 날짜의 일기가 있습니다.',
      HttpStatus.BAD_REQUEST,
      'DIARY_ALREADY_EXISTS',
    );
  }
}

export class DiaryNotCreatedException extends DiaryException {
  constructor() {
    super('일기를 생성할 수 없습니다.', HttpStatus.BAD_REQUEST, 'DIARY_NOT_CREATED');
  }
}

export class DiaryNotUpdatedException extends DiaryException {
  constructor() {
    super('일기를 수정할 수 없습니다.', HttpStatus.BAD_REQUEST, 'DIARY_NOT_UPDATED');
  }
}

export class DiaryNotDeletedException extends DiaryException {
  constructor() {
    super('일기를 삭제할 수 없습니다.', HttpStatus.BAD_REQUEST, 'DIARY_NOT_DELETED');
  }
}

export class InvalidDateException extends DiaryException {
  constructor() {
    super('유효하지 않은 날짜입니다.', HttpStatus.BAD_REQUEST, 'INVALID_DATE');
  }
}

export class InvalidDateRangeException extends DiaryException {
  constructor() {
    super(
      '유효하지 않은 날짜 범위입니다.',
      HttpStatus.BAD_REQUEST,
      'INVALID_DATE_RANGE',
    );
  }
}

export class InvalidEndDateException extends DiaryException {
  constructor() {
    super(
      '현재 날짜 이전의 날짜를 입력해주세요.',
      HttpStatus.BAD_REQUEST,
      'INVALID_END_DATE',
    );
  }
}
