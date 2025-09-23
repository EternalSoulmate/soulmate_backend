import {
  IsBoolean,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsNumber,
  ValidateNested,
  IsArray,
  Matches,
} from "class-validator";
import { Transform, Type } from "class-transformer";
import { EmotionData } from "src/common/databases/postgre/entity/diary.entity";


export class CreateDiaryDto {

  @IsString()
  @IsNotEmpty()
  todayDiary: string;
    
  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  date: string;  // Date가 아닌 string으로 받기

  @IsString()
  @IsNotEmpty()
  advice: string;

  @IsArray()
  @ValidateNested({ each: true }) // 배열의 각 요소를 검증
  @Type(() => EmotionData)     // 타입 변환
  @IsNotEmpty()
  emotionData: EmotionData[];  //{emotion:number, summary:string, cause:string}[]
  @IsBoolean()
  @IsOptional()
  isScrap: boolean;

  @IsBoolean()
  @IsOptional()
  isPublic: boolean;

  @IsString()
  @IsOptional()
  image: string;

  @IsString()
  @IsOptional()
  singURL: string;

  @IsNumber()
  @IsOptional()
  beforeId: number;
}

export class CreateDiaryResponseDto {
  id: string;
  summary: string;
  content: string;
  image: string;
  singURL: string;
  isScrap: boolean;
  isPublic: boolean;
}
