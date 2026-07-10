import { IsEnum, IsOptional, IsString } from 'class-validator';
import { EmotionType } from 'src/common/databases/postgre/entity/emotion.entity';
export class UpdateEmotionDto {
  @IsEnum(EmotionType)
  @IsOptional()
    emotionType?: EmotionType;

  @IsString()
  @IsOptional()
    imageUrl?: string;
}