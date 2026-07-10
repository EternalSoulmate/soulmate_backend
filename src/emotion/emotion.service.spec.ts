import { Test, TestingModule } from '@nestjs/testing';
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

  // 회귀 테스트: update()의 affected가 null/undefined일 때도 숫자를 반환해야 한다 (과거: undefined 반환 가능했던 타입 버그)
  it('updateEmotion returns 0 when the repository reports no affected rows', async () => {
    mockEmotionRepository.updateEmotion.mockResolvedValue({ affected: null });

    const result = await emotionService.updateEmotion(1, { imageUrl: 'x' } as never);

    expect(result).toBe(0);
  });

  it('updateEmotion returns the affected row count', async () => {
    mockEmotionRepository.updateEmotion.mockResolvedValue({ affected: 1 });

    const result = await emotionService.updateEmotion(1, { imageUrl: 'x' } as never);

    expect(result).toBe(1);
  });

  it('deleteEmotion delegates to the repository', async () => {
    await emotionService.deleteEmotion(1);

    expect(mockEmotionRepository.deleteEmotion).toHaveBeenCalledWith(1);
  });
});
