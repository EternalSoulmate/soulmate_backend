import { HttpStatus } from '@nestjs/common';
import { BaseException } from '../common/exceptions/base.exception';
import {
  DiaryNotFoundException,
  InvalidDateException,
  DiaryAlreadyExistsSameDateException,
  DiaryNotCreatedException,
  DiaryNotUpdatedException,
  DiaryNotDeletedException,
  InvalidDateRangeException,
  InvalidEndDateException,
} from './diaries.exception';

describe('diaries.exception', () => {
  it('extends BaseException with a specific errorCode', () => {
    const exception = new DiaryNotFoundException();
    expect(exception).toBeInstanceOf(BaseException);
    expect(exception.getStatus()).toBe(HttpStatus.NOT_FOUND);
    const response = exception.getResponse() as { success: boolean; errorCode: string; message: string };
    expect(response).toMatchObject({
      success: false,
      errorCode: 'DIARY_NOT_FOUND',
      message: '일기를 찾을 수 없습니다.',
    });
  });

  it('InvalidDateException maps to 400 with its own errorCode', () => {
    const exception = new InvalidDateException();
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((exception.getResponse() as { errorCode: string }).errorCode).toBe('INVALID_DATE');
  });

  it.each([
    [DiaryAlreadyExistsSameDateException, 'DIARY_ALREADY_EXISTS'],
    [DiaryNotCreatedException, 'DIARY_NOT_CREATED'],
    [DiaryNotUpdatedException, 'DIARY_NOT_UPDATED'],
    [DiaryNotDeletedException, 'DIARY_NOT_DELETED'],
    [InvalidDateRangeException, 'INVALID_DATE_RANGE'],
    [InvalidEndDateException, 'INVALID_END_DATE'],
  ])('%p maps to 400 with errorCode %s', (ExceptionClass, errorCode) => {
    const exception = new ExceptionClass();
    expect(exception.getStatus()).toBe(HttpStatus.BAD_REQUEST);
    expect((exception.getResponse() as { errorCode: string }).errorCode).toBe(errorCode);
  });
});
