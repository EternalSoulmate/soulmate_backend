import { Test, TestingModule } from '@nestjs/testing';
import { DiariesController } from './diaries.controller';
import { DiariesService } from './diaries.service';
import { AuthGuard } from 'src/auth/common/auth.guard';

describe('DiariesController', () => {
  let controller: DiariesController;

  const mockDiariesService = {
    getDiaries: jest.fn(),
    getDiaryByUserId: jest.fn(),
    getDiaryByMonth: jest.fn(),
    getDiaryByDate: jest.fn(),
    createDiary: jest.fn(),
    updateDiary: jest.fn(),
    deleteDiary: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [DiariesController],
      providers: [{ provide: DiariesService, useValue: mockDiariesService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = moduleRef.get(DiariesController);
  });

  describe('getDiaries (pagination + user scoping)', () => {
    it('defaults to page 1 / limit 20 when no query params are given', async () => {
      mockDiariesService.getDiaries.mockResolvedValue([]);

      await controller.getDiaries('user-1', {});

      expect(mockDiariesService.getDiaries).toHaveBeenCalledWith('user-1', 1, 20);
    });

    it('forwards the validated page/limit numbers from the query DTO', async () => {
      mockDiariesService.getDiaries.mockResolvedValue([]);

      await controller.getDiaries('user-1', { page: 3, limit: 5 });

      expect(mockDiariesService.getDiaries).toHaveBeenCalledWith('user-1', 3, 5);
    });
  });

  it('getDiary scopes to the authenticated user only', async () => {
    mockDiariesService.getDiaryByUserId.mockResolvedValue([]);

    await controller.getDiary({ id: 'user-1' } as never);

    expect(mockDiariesService.getDiaryByUserId).toHaveBeenCalledWith('user-1');
  });

  it('getDiaryByDate (month view) forwards the validated year/month and scopes to the user', async () => {
    mockDiariesService.getDiaryByMonth.mockResolvedValue([]);

    await controller.getDiaryByDate({ id: 'user-1' } as never, { year: 2026, month: 7 });

    expect(mockDiariesService.getDiaryByMonth).toHaveBeenCalledWith('user-1', 2026, 7);
  });

  it('getDiaryByDateMonth (day detail) forwards the validated year/month/date and scopes to the user', async () => {
    mockDiariesService.getDiaryByDate.mockResolvedValue({ id: 1 });

    await controller.getDiaryByDateMonth({ id: 'user-1' } as never, { year: 2026, month: 7, date: 10 });

    expect(mockDiariesService.getDiaryByDate).toHaveBeenCalledWith('user-1', 2026, 7, 10);
  });

  it('createDiary forwards the authenticated userId and body', async () => {
    const dto = { todayDiary: 'hi' };
    mockDiariesService.createDiary.mockResolvedValue({ id: 1 });

    await controller.createDiary('user-1', dto as never);

    expect(mockDiariesService.createDiary).toHaveBeenCalledWith('user-1', dto);
  });

  describe('updateDiary / deleteDiary (IDOR regression — must always pass the caller userId)', () => {
    it('updateDiary passes id, the authenticated userId, and todayDiary to the service', async () => {
      mockDiariesService.updateDiary.mockResolvedValue({ affected: 1 });

      await controller.updateDiary('owner-user', 5, { todayDiary: 'updated' } as never);

      expect(mockDiariesService.updateDiary).toHaveBeenCalledWith(5, 'owner-user', 'updated');
    });

    it('deleteDiary passes id and the authenticated userId to the service', async () => {
      mockDiariesService.deleteDiary.mockResolvedValue(undefined);

      await controller.deleteDiary('owner-user', 5);

      expect(mockDiariesService.deleteDiary).toHaveBeenCalledWith(5, 'owner-user');
    });
  });
});
