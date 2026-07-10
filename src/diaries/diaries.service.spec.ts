import { Test, TestingModule } from '@nestjs/testing';
import { DiariesService } from './diaries.service';
import { DiariesRepository } from './diaries.repository';
import { CreateDiaryDto } from './dto/createDiary.dto';

describe('DiariesService', () => {
  let diariesService: DiariesService;

  const mockDiariesRepository = {
    findDiaryById: jest.fn(),
    updateDiary: jest.fn(),
    deleteDiary: jest.fn(),
    createDiary: jest.fn(),
    updateDiaryContent: jest.fn(),
    findTodaysDiary: jest.fn(),
    findDiaries: jest.fn(),
    findDiaryByUserId: jest.fn(),
    findDiariesByDate: jest.fn(),
    findDiariesByMonth: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        DiariesService,
        { provide: DiariesRepository, useValue: mockDiariesRepository },
      ],
    }).compile();

    diariesService = moduleRef.get(DiariesService);
  });

  describe('updateDiary (ownership check / IDOR regression)', () => {
    it('rejects updating a diary that belongs to a different user', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue({
        id: 1,
        userId: 'owner-user',
      });

      await expect(
        diariesService.updateDiary(1, 'attacker-user', 'hacked content'),
      ).rejects.toThrow('일기를 찾을 수 없습니다.');
      expect(mockDiariesRepository.updateDiary).not.toHaveBeenCalled();
    });

    it('allows the owner to update their own diary', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue({
        id: 1,
        userId: 'owner-user',
      });
      mockDiariesRepository.updateDiary.mockResolvedValue({ affected: 1 });

      const result = await diariesService.updateDiary(1, 'owner-user', 'my content');

      expect(result.affected).toBe(1);
      expect(mockDiariesRepository.updateDiary).toHaveBeenCalledWith(1, 'my content');
    });

    it('rejects when the diary does not exist', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue(null);

      await expect(
        diariesService.updateDiary(999, 'any-user', 'content'),
      ).rejects.toThrow('일기를 찾을 수 없습니다.');
    });

    it('sanitizes HTML in the updated content (XSS regression)', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue({
        id: 1,
        userId: 'owner-user',
      });
      mockDiariesRepository.updateDiary.mockResolvedValue({ affected: 1 });

      await diariesService.updateDiary(1, 'owner-user', '<script>alert(1)</script>');

      expect(mockDiariesRepository.updateDiary).toHaveBeenCalledWith(
        1,
        '&lt;script&gt;alert(1)&lt;&#x2F;script&gt;',
      );
    });
  });

  describe('deleteDiary (ownership check / IDOR regression)', () => {
    it('rejects deleting a diary that belongs to a different user', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue({
        id: 1,
        userId: 'owner-user',
      });

      await expect(
        diariesService.deleteDiary(1, 'attacker-user'),
      ).rejects.toThrow('일기를 찾을 수 없습니다.');
      expect(mockDiariesRepository.deleteDiary).not.toHaveBeenCalled();
    });

    it('allows the owner to delete their own diary', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue({
        id: 1,
        userId: 'owner-user',
      });
      mockDiariesRepository.deleteDiary.mockResolvedValue(1);

      await expect(
        diariesService.deleteDiary(1, 'owner-user'),
      ).resolves.toBeUndefined();
      expect(mockDiariesRepository.deleteDiary).toHaveBeenCalledWith(1);
    });
  });

  describe('createDiary (unique constraint conflict fallback)', () => {
    const dto: CreateDiaryDto = {
      todayDiary: 'today',
      date: new Date('2026-07-10'),
      advice: 'advice',
      emotionData: [],
    } as CreateDiaryDto;

    it('falls back to updating today\'s diary when a concurrent request already created it', async () => {
      mockDiariesRepository.findTodaysDiary
        .mockResolvedValueOnce(null) // 최초 조회: 아직 없음
        .mockResolvedValueOnce({ id: 42, userId: 'user-1' }); // 재조회: 동시 요청이 먼저 만듦

      const uniqueViolation = Object.assign(new Error('duplicate key'), { code: '23505' });
      mockDiariesRepository.createDiary.mockRejectedValue(uniqueViolation);
      mockDiariesRepository.updateDiaryContent.mockResolvedValue({ affected: 1 });

      const result = await diariesService.createDiary('user-1', dto);

      expect(result.id).toBe(42);
      expect(mockDiariesRepository.updateDiaryContent).toHaveBeenCalledWith(42, dto);
    });

    it('rethrows non-conflict errors from createDiary', async () => {
      mockDiariesRepository.findTodaysDiary.mockResolvedValue(null);
      mockDiariesRepository.createDiary.mockRejectedValue(new Error('some other db error'));

      await expect(diariesService.createDiary('user-1', dto)).rejects.toThrow(
        'some other db error',
      );
    });

    it('updates the existing diary in place when one already exists for today', async () => {
      mockDiariesRepository.findTodaysDiary.mockResolvedValue({ id: 7, userId: 'user-1' });
      mockDiariesRepository.updateDiaryContent.mockResolvedValue({ affected: 1 });

      const result = await diariesService.createDiary('user-1', dto);

      expect(result.id).toBe(7);
      expect(mockDiariesRepository.createDiary).not.toHaveBeenCalled();
      expect(mockDiariesRepository.updateDiaryContent).toHaveBeenCalledWith(7, dto);
    });
  });

  describe('getDiaries (scoping / pagination)', () => {
    it('scopes the query to the requesting user and forwards pagination', async () => {
      mockDiariesRepository.findDiaries.mockResolvedValue([{ id: 1, userId: 'user-1' }]);

      const result = await diariesService.getDiaries('user-1', 2, 10);

      expect(result).toHaveLength(1);
      expect(mockDiariesRepository.findDiaries).toHaveBeenCalledWith('user-1', 2, 10);
    });
  });

  describe('getDiaryByUserId', () => {
    it('rejects an invalid userId without querying the repository', async () => {
      await expect(diariesService.getDiaryByUserId('')).rejects.toThrow(
        '일기를 찾을 수 없습니다.',
      );
      expect(mockDiariesRepository.findDiaryByUserId).not.toHaveBeenCalled();
    });

    it('returns all diaries scoped to the user', async () => {
      mockDiariesRepository.findDiaryByUserId.mockResolvedValue([
        { id: 1, userId: 'user-1' },
        { id: 2, userId: 'user-1' },
      ]);

      const result = await diariesService.getDiaryByUserId('user-1');

      expect(result).toHaveLength(2);
    });
  });

  describe('getDiaryByDate', () => {
    it('rejects out-of-range date parameters without querying the repository', async () => {
      await expect(
        diariesService.getDiaryByDate('user-1', 1999, 13, 40),
      ).rejects.toThrow('유효하지 않은 날짜입니다.');
      expect(mockDiariesRepository.findDiariesByDate).not.toHaveBeenCalled();
    });

    it('throws when no diary is found for the given date', async () => {
      mockDiariesRepository.findDiariesByDate.mockResolvedValue(null);

      await expect(
        diariesService.getDiaryByDate('user-1', 2026, 7, 10),
      ).rejects.toThrow('일기를 찾을 수 없습니다.');
    });

    it('returns the diary for a valid date', async () => {
      mockDiariesRepository.findDiariesByDate.mockResolvedValue({ id: 1, userId: 'user-1' });

      const result = await diariesService.getDiaryByDate('user-1', 2026, 7, 10);

      expect(result.id).toBe(1);
    });
  });

  describe('getDiaryByMonth', () => {
    it('forwards to the repository and returns the month summary', async () => {
      mockDiariesRepository.findDiariesByMonth.mockResolvedValue([
        { date: new Date('2026-07-01'), emotionData: [] },
      ]);

      const result = await diariesService.getDiaryByMonth('user-1', 2026, 7);

      expect(result).toHaveLength(1);
      expect(mockDiariesRepository.findDiariesByMonth).toHaveBeenCalledWith('user-1', 2026, 7);
    });
  });

  describe('BaseService generic overrides', () => {
    it('create() delegates to createDiary', async () => {
      mockDiariesRepository.findTodaysDiary.mockResolvedValue(null);
      mockDiariesRepository.createDiary.mockResolvedValue({ id: 5, userId: 'user-1' });

      const result = await diariesService.create({
        userId: 'user-1',
        todayDiary: 'x',
        date: new Date(),
        advice: 'a',
        emotionData: [],
      });

      expect(result.id).toBe(5);
    });

    it('update() rejects when the diary does not exist', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue(null);

      await expect(
        diariesService.update(999, { todayDiary: 'x' }),
      ).rejects.toThrow('일기를 찾을 수 없습니다.');
    });

    it('update() uses the diary\'s own userId, not an attacker-supplied one', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue({ id: 1, userId: 'owner-user' });
      mockDiariesRepository.updateDiary.mockResolvedValue({ affected: 1 });

      await diariesService.update(1, { todayDiary: 'updated' });

      expect(mockDiariesRepository.updateDiary).toHaveBeenCalledWith(1, 'updated');
    });

    it('delete() rejects when the diary does not exist', async () => {
      mockDiariesRepository.findDiaryById.mockResolvedValue(null);

      await expect(diariesService.delete(999)).rejects.toThrow('일기를 찾을 수 없습니다.');
      expect(mockDiariesRepository.deleteDiary).not.toHaveBeenCalled();
    });

    it('findAll() returns an empty array (diaries are always user-scoped)', async () => {
      await expect(diariesService.findAll()).resolves.toEqual([]);
    });
  });
});
