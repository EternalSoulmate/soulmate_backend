import { IsNotEmpty, IsNumber, IsOptional, IsString } from "class-validator";
import { EmotionType } from "src/common/databases/postgre/entity/emotion.entity";
export class UpdateEmotionDto {
    
    @IsString()
    @IsOptional()
    emotionType?: EmotionType;

    @IsString()
    @IsOptional()
    imageUrl?: string;
}