import { ArgumentsHost, BadRequestException, HttpStatus, NotFoundException } from '@nestjs/common';
import { QueryFailedError } from 'typeorm';
import { HttpErrorFilter } from './http-exception.filter';
import { BaseException } from './base.exception';

function createMockHost() {
  const json = jest.fn();
  const status = jest.fn().mockReturnValue({ json });
  const response = { status };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({}),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('HttpErrorFilter', () => {
  let filter: HttpErrorFilter;

  beforeEach(() => {
    filter = new HttpErrorFilter();
  });

  it('normalizes a plain HttpException (string response) into the standard envelope', () => {
    const { host, status, json } = createMockHost();

    filter.catch(new NotFoundException('찾을 수 없습니다'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.NOT_FOUND);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        success: false,
        message: '찾을 수 없습니다',
        errorCode: 'ERROR',
        statusCode: HttpStatus.NOT_FOUND,
        data: null,
      }),
    );
  });

  it('extracts message/errorCode from a BaseException-style object response', () => {
    const { host, status, json } = createMockHost();
    class SampleConflict extends BaseException {
      constructor() {
        super('이미 존재합니다', HttpStatus.CONFLICT, 'RESOURCE_CONFLICT');
      }
    }

    filter.catch(new SampleConflict(), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({
        message: '이미 존재합니다',
        errorCode: 'RESOURCE_CONFLICT',
        statusCode: HttpStatus.CONFLICT,
      }),
    );
  });

  it('falls back to a generic ERROR code when the object response has no message/errorCode', () => {
    const { host, status, json } = createMockHost();

    filter.catch(new BadRequestException({ foo: 'bar' }), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.BAD_REQUEST);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ message: '알 수 없는 서버 오류입니다.', errorCode: 'ERROR' }),
    );
  });

  describe('QueryFailedError handling (통합 필터의 핵심 — DB 에러도 잡아야 함)', () => {
    it('maps a unique-violation (23505) to 409 CONFLICT', () => {
      const { host, status, json } = createMockHost();
      const dbError = new QueryFailedError('INSERT ...', [], { code: '23505' } as never);

      filter.catch(dbError, host);

      expect(status).toHaveBeenCalledWith(HttpStatus.CONFLICT);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ errorCode: 'RESOURCE_CONFLICT', message: '이미 존재하는 리소스입니다.' }),
      );
    });

    it('maps any other DB error to 500 with a generic database-error message', () => {
      const { host, status, json } = createMockHost();
      const dbError = new QueryFailedError('SELECT ...', [], { code: '42601' } as never);

      filter.catch(dbError, host);

      expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
      expect(json).toHaveBeenCalledWith(
        expect.objectContaining({ errorCode: 'DATABASE_ERROR' }),
      );
    });
  });

  it('maps an arbitrary unhandled Error (not HttpException, not QueryFailedError) to a generic 500', () => {
    const { host, status, json } = createMockHost();

    filter.catch(new TypeError('boom'), host);

    expect(status).toHaveBeenCalledWith(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ errorCode: 'ERROR', message: '알 수 없는 서버 오류입니다.' }),
    );
  });
});
