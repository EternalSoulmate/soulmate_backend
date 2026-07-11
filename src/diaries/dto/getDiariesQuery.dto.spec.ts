import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  GetDiariesQueryDto,
  GetDiaryByMonthQueryDto,
  GetDiaryByDateQueryDto,
} from './getDiariesQuery.dto';

describe('GetDiariesQueryDto', () => {
  it('accepts valid page/limit values', async () => {
    const dto = plainToInstance(GetDiariesQueryDto, { page: '2', limit: '20' });

    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects a non-integer page (NaN-bypass regression)', async () => {
    const dto = plainToInstance(GetDiariesQueryDto, { page: 'abc' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'page')).toBe(true);
  });

  it('rejects a limit above the max', async () => {
    const dto = plainToInstance(GetDiariesQueryDto, { limit: '101' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'limit')).toBe(true);
  });
});

describe('GetDiaryByMonthQueryDto', () => {
  it('accepts a valid year/month', async () => {
    const dto = plainToInstance(GetDiaryByMonthQueryDto, { year: '2026', month: '7' });

    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects an out-of-range year', async () => {
    const dto = plainToInstance(GetDiaryByMonthQueryDto, { year: '1999', month: '7' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'year')).toBe(true);
  });

  it('rejects an out-of-range month', async () => {
    const dto = plainToInstance(GetDiaryByMonthQueryDto, { year: '2026', month: '13' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'month')).toBe(true);
  });
});

describe('GetDiaryByDateQueryDto', () => {
  it('accepts a valid full date', async () => {
    const dto = plainToInstance(GetDiaryByDateQueryDto, { year: '2026', month: '7', date: '10' });

    expect(await validate(dto)).toHaveLength(0);
  });

  it('rejects an out-of-range date', async () => {
    const dto = plainToInstance(GetDiaryByDateQueryDto, { year: '2026', month: '7', date: '32' });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'date')).toBe(true);
  });
});
