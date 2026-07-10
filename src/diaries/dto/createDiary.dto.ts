import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  ValidateNested,
  IsArray,
  Matches,
  IsDate, // 💡 [추가]
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { EmotionData } from 'src/common/databases/postgre/entity/diary.entity';


export class CreateDiaryDto {

  @IsString()
  @IsNotEmpty()
    todayDiary!: string;
    
  // --- 💡 [수정] string -> Date ---
  @IsDate() // 1. IsDate로 변경
  @Type(() => Date) // 2. JSON 직렬화된 문자열을 Date 객체로 변환
  @IsNotEmpty()
    date!: Date;  // 3. Date 타입으로 변경
  // --- [수정 끝] ---

  @IsString()
  @IsNotEmpty()
    advice!: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EmotionData)
  @IsNotEmpty()
    emotionData!: EmotionData[];
  
  @IsBoolean()
  @IsOptional()
    isScrap?: boolean;

  @IsBoolean()
  @IsOptional()
    isPublic?: boolean;

  @IsString()
  @IsOptional()
    image?: string;

  @IsString()
  @IsOptional()
    singURL?: string;

  @IsNumber()
  @IsOptional()
    beforeId?: number;
}

export class CreateDiaryResponseDto {
  id!: string;

  summary!: string;

  content!: string;

  image!: string;

  singURL!: string;

  isScrap!: boolean;

  isPublic!: boolean;
}