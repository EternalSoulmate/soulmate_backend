import { IsEnum, IsNotEmpty, IsString } from 'class-validator';
import { EmotionType } from 'src/common/databases/postgre/entity/emotion.entity';

export class CreateEmotionDto {
  // EmotionType은 숫자 enum(1~7)이라 @IsString()과 @IsEnum()을 같이 걸면
  // 어떤 값도 두 검증을 동시에 통과할 수 없어 POST /emotion이 항상 400을
  // 반환했다 (문자열이면 IsEnum 실패, enum 값이면 IsString 실패).
  @IsEnum(EmotionType)
    emotionType!: EmotionType;

  @IsString()
  @IsNotEmpty()
    imageUrl!: string;
}