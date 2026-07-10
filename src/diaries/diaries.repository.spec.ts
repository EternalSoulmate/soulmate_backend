import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { Between } from 'typeorm';
import { DiariesRepository } from './diaries.repository';
import { Diary } from 'src/common/databases/postgre/entity/diary.entity';

describe('DiariesRepository', () => {
  let repository: DiariesRepository;

  const mockTypeOrmRepository = {
    find: jest.fn(),
    findOne: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        DiariesRepository,
        { provide: getRepositoryToken(Diary), useValue: mockTypeOrmRepository },
      ],
    }).compile();

    repository = moduleRef.get(DiariesRepository);
  });

  describe('findDiaries (pagination)', () => {
    it('computes skip/take from page and limit, scoped to the user', async () => {
      mockTypeOrmRepository.find.mockResolvedValue([]);

      await repository.findDiaries('user-1', 3, 10);

      expect(mockTypeOrmRepository.find).toHaveBeenCalledWith({
        where: { user: { id: 'user-1' } },
        order: { date: 'DESC' },
        skip: 20, // (3-1) * 10
        take: 10,
      });
    });

    it('page 1 does not skip any rows', async () => {
      mockTypeOrmRepository.find.mockResolvedValue([]);

      await repository.findDiaries('user-1', 1, 20);

      expect(mockTypeOrmRepository.find).toHaveBeenCalledWith(
        expect.objectContaining({ skip: 0, take: 20 }),
      );
    });
  });

  describe('findDiariesByDate (UTC day-boundary regression)', () => {
    it('queries using UTC start/end-of-day boundaries regardless of server timezone', async () => {
      mockTypeOrmRepository.findOne.mockResolvedValue(null);

      await repository.findDiariesByDate('user-1', 2026, 7, 10);

      const call = mockTypeOrmRepository.findOne.mock.calls[0][0];
      const betweenArgs = call.where.date;
      // Between()은 [start, end] 튜플을 담은 FindOperator를 반환한다.
      expect(betweenArgs._value[0].toISOString()).toBe('2026-07-10T00:00:00.000Z');
      expect(betweenArgs._value[1].toISOString()).toBe('2026-07-10T23:59:59.999Z');
      expect(call.where.user).toEqual({ id: 'user-1' });
    });
  });

  describe('findDiariesByMonth (UTC month-boundary regression)', () => {
    it('queries the full calendar month in UTC and projects only date/emotionData', async () => {
      mockTypeOrmRepository.find.mockResolvedValue([]);

      await repository.findDiariesByMonth('user-1', 2026, 2);

      const call = mockTypeOrmRepository.find.mock.calls[0][0];
      expect(call.select).toEqual({ date: true, emotionData: true });
      const betweenArgs = call.where.date;
      expect(betweenArgs._value[0].toISOString()).toBe('2026-02-01T00:00:00.000Z');
      // 2월 28일(윤년 아님) 23:59:59.999까지
      expect(betweenArgs._value[1].toISOString()).toBe('2026-02-28T23:59:59.999Z');
    });
  });

  describe('createDiary', () => {
    it('creates a diary associated with the given userId', async () => {
      const dto = { todayDiary: 'hello', date: new Date() };
      mockTypeOrmRepository.create.mockReturnValue({ ...dto, user: { id: 'user-1' } });
      mockTypeOrmRepository.save.mockResolvedValue({ id: 1 });

      await repository.createDiary('user-1', dto as never);

      expect(mockTypeOrmRepository.create).toHaveBeenCalledWith({
        ...dto,
        user: { id: 'user-1' },
      });
    });
  });

  describe('deleteDiary', () => {
    it('returns the affected row count', async () => {
      mockTypeOrmRepository.delete.mockResolvedValue({ affected: 1 });

      const result = await repository.deleteDiary(1);

      expect(result).toBe(1);
    });

    it('returns 0 when affected is null/undefined', async () => {
      mockTypeOrmRepository.delete.mockResolvedValue({ affected: null });

      const result = await repository.deleteDiary(1);

      expect(result).toBe(0);
    });
  });
});
