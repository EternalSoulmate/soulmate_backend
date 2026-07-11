import { Test, TestingModule } from '@nestjs/testing';
import { NotFoundException } from '@nestjs/common';
import { EmotionService } from './emotion.service';
import { EmotionRepository } from './emotion.repository';

describe('EmotionService', () => {
  let emotionService: EmotionService;

  const mockEmotionRepository = {
    findAll: jest.fn(),
    createEmotion: jest.fn(),
    updateEmotion: jest.fn(),
    deleteEmotion: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        EmotionService,
        { provide: EmotionRepository, useValue: mockEmotionRepository },
      ],
    }).compile();

    emotionService = moduleRef.get(EmotionService);
  });

  it('getEmotions returns all emotions from the repository', async () => {
    mockEmotionRepository.findAll.mockResolvedValue([{ id: 1 }, { id: 2 }]);

    const result = await emotionService.getEmotions();

    expect(result).toHaveLength(2);
  });

  it('createEmotion forwards the dto to the repository', async () => {
    const dto = { emotionType: 1, imageUrl: 'http://example.com/a.png' };
    mockEmotionRepository.createEmotion.mockResolvedValue({ id: 1, ...dto });

    const result = await emotionService.createEmotion(dto as never);

    expect(result).toMatchObject(dto);
    expect(mockEmotionRepository.createEmotion).toHaveBeenCalledWith(dto);
  });

  // 회귀 테스트: 예전엔 affected===0이어도 그냥 0을 반환해서, 존재하지 않는 id를
  // 수정/삭제해도 클라이언트에는 200(성공)으로 보였다. NotFound로 구분되어야 한다.
  it('updateEmotion throws NotFoundException when the repository reports no affected rows', async () => {
    mockEmotionRepository.updateEmotion.mockResolvedValue({ affected: null });

    await expect(
      emotionService.updateEmotion(1, { imageUrl: 'x' } as never),
    ).rejects.toThrow(NotFoundException);
  });

  it('updateEmotion returns the affected row count on success', async () => {
    mockEmotionRepository.updateEmotion.mockResolvedValue({ affected: 1 });

    const result = await emotionService.updateEmotion(1, { imageUrl: 'x' } as never);

    expect(result).toBe(1);
  });

  it('deleteEmotion delegates to the repository and succeeds when a row was deleted', async () => {
    mockEmotionRepository.deleteEmotion.mockResolvedValue({ affected: 1 });

    await emotionService.deleteEmotion(1);

    expect(mockEmotionRepository.deleteEmotion).toHaveBeenCalledWith(1);
  });

  it('deleteEmotion throws NotFoundException when no row was deleted', async () => {
    mockEmotionRepository.deleteEmotion.mockResolvedValue({ affected: 0 });

    await expect(emotionService.deleteEmotion(999)).rejects.toThrow(NotFoundException);
  });
});
