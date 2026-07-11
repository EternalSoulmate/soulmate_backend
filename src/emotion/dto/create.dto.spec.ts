import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateEmotionDto } from './create.dto';
import { EmotionType } from '../../common/databases/postgre/entity/emotion.entity';

describe('CreateEmotionDto', () => {
  // 회귀 테스트: @IsString()과 @IsEnum(숫자 enum)을 동시에 걸면 어떤 값도
  // 통과할 수 없어 POST /emotion이 항상 400을 반환하던 버그가 있었다.
  it('accepts a valid numeric EmotionType value', async () => {
    const dto = plainToInstance(CreateEmotionDto, {
      emotionType: EmotionType.HAPPINESS,
      imageUrl: 'https://example.com/happy.png',
    });

    const errors = await validate(dto);

    expect(errors).toHaveLength(0);
  });

  it('rejects a value outside the enum range', async () => {
    const dto = plainToInstance(CreateEmotionDto, {
      emotionType: 999,
      imageUrl: 'https://example.com/happy.png',
    });

    const errors = await validate(dto);

    expect(errors.some((e) => e.property === 'emotionType')).toBe(true);
  });
});
