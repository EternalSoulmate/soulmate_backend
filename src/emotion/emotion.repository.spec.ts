import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EmotionRepository } from './emotion.repository';
import { Emotion } from 'src/common/databases/postgre/entity/emotion.entity';

describe('EmotionRepository', () => {
  let repository: EmotionRepository;

  const mockTypeOrmRepository = {
    find: jest.fn(),
    save: jest.fn(),
    update: jest.fn(),
    delete: jest.fn(),
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    const moduleRef: TestingModule = await Test.createTestingModule({
      providers: [
        EmotionRepository,
        { provide: getRepositoryToken(Emotion), useValue: mockTypeOrmRepository },
      ],
    }).compile();

    repository = moduleRef.get(EmotionRepository);
  });

  it('findAll delegates to repository.find()', async () => {
    mockTypeOrmRepository.find.mockResolvedValue([{ id: 1 }]);

    const result = await repository.findAll();

    expect(result).toEqual([{ id: 1 }]);
    expect(mockTypeOrmRepository.find).toHaveBeenCalledWith();
  });

  it('createEmotion delegates to repository.save() with the dto', async () => {
    const dto = { emotionType: 1, imageUrl: 'http://example.com/a.png' };
    mockTypeOrmRepository.save.mockResolvedValue({ id: 1, ...dto });

    const result = await repository.createEmotion(dto as never);

    expect(result).toMatchObject(dto);
    expect(mockTypeOrmRepository.save).toHaveBeenCalledWith(dto);
  });

  it('updateEmotion delegates to repository.update() with the id and dto', async () => {
    mockTypeOrmRepository.update.mockResolvedValue({ affected: 1 });

    const result = await repository.updateEmotion(5, { imageUrl: 'x' } as never);

    expect(result).toEqual({ affected: 1 });
    expect(mockTypeOrmRepository.update).toHaveBeenCalledWith(5, { imageUrl: 'x' });
  });

  it('deleteEmotion delegates to repository.delete() with the id', async () => {
    mockTypeOrmRepository.delete.mockResolvedValue({ affected: 1 });

    const result = await repository.deleteEmotion(5);

    expect(result).toEqual({ affected: 1 });
    expect(mockTypeOrmRepository.delete).toHaveBeenCalledWith(5);
  });
});
