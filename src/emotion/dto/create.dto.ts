import { IsEnum, IsNotEmpty, IsString } from "class-validator";
import { EmotionType } from "src/common/databases/postgre/entity/emotion.entity";

export class CreateEmotionDto {
    @IsString()
    @IsNotEmpty()
    @IsEnum(EmotionType)
    emotionType: EmotionType;

    @IsString()
    @IsNotEmpty()
    imageUrl: string;
}