import { Test, TestingModule } from '@nestjs/testing';
import { EmotionController } from './emotion.controller';
import { EmotionService } from './emotion.service';
import { AuthGuard } from 'src/auth/common/auth.guard';

describe('EmotionController', () => {
  let controller: EmotionController;

  const mockEmotionService = {
    getEmotions: jest.fn(),
    createEmotion: jest.fn(),
    updateEmotion: jest.fn(),
    deleteEmotion: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      controllers: [EmotionController],
      providers: [{ provide: EmotionService, useValue: mockEmotionService }],
    })
      .overrideGuard(AuthGuard)
      .useValue({ canActivate: () => true })
      .compile();

    controller = moduleRef.get(EmotionController);
  });

  it('getEmotions forwards to the service', async () => {
    mockEmotionService.getEmotions.mockResolvedValue([{ id: 1 }]);

    const result = await controller.getEmotions();

    expect(result).toEqual([{ id: 1 }]);
  });

  it('createEmotion forwards the body to the service', async () => {
    const dto = { emotionType: 1, imageUrl: 'http://x.png' };
    mockEmotionService.createEmotion.mockResolvedValue({ id: 1, ...dto });

    await controller.createEmotion(dto as never);

    expect(mockEmotionService.createEmotion).toHaveBeenCalledWith(dto);
  });

  describe('updateEmotion / deleteEmotion (@Param(id) regression)', () => {
    // 과거 버그: 핸들러가 @Param('id') 대신 @Query() emotionId를 받아서
    // PATCH/DELETE /emotion/:id 의 경로 파라미터가 전혀 서비스에 전달되지 않았다.
    it('updateEmotion passes the numeric path param id (not the body) to the service', async () => {
      const dto = { imageUrl: 'http://new.png' };
      mockEmotionService.updateEmotion.mockResolvedValue(1);

      await controller.updateEmotion(42, dto as never);

      expect(mockEmotionService.updateEmotion).toHaveBeenCalledWith(42, dto);
    });

    it('deleteEmotion passes the numeric path param id to the service', async () => {
      mockEmotionService.deleteEmotion.mockResolvedValue(undefined);

      await controller.deleteEmotion(42);

      expect(mockEmotionService.deleteEmotion).toHaveBeenCalledWith(42);
    });
  });
});
