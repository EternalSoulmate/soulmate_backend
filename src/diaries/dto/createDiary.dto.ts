import { IsBoolean, IsNotEmpty, IsNumber, IsOptional, IsString } from "class-validator";

export class CreateDiaryDto {
  @IsString()
  @IsNotEmpty()
  summary: string;

  @IsString()
  @IsNotEmpty()
  content: string;

  @IsNumber()
  @IsNotEmpty()
  emotionId: number;

  @IsBoolean()
  @IsNotEmpty()
  isScrap: boolean;

  @IsBoolean()
  @IsOptional()
  // 사용하지 않으니까 일단은 optional로 true값 받게 설정
  isPublic: boolean = true;
  
  @IsString()
  @IsOptional()
  image?: string;

  @IsString()
  @IsOptional()
  singURL?: string;
}

export class CreateDiaryResponseDto {
  id: string;
  title: string;
  content: string;
  image: string;
  singURL: string;
  isScrap: boolean;
  isPublic: boolean;
  emotionId: number;
}

