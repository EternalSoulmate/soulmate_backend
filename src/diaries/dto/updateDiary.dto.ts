import { IsBoolean, IsNumber } from "class-validator";

import { IsOptional } from "class-validator";

import { IsString } from "class-validator";

export class UpdateDiaryDto {
  @IsString()
  @IsOptional()
  summary?: string;

  @IsString()
  @IsOptional()
  content?: string;

  @IsString()
  @IsOptional()
  image?: string;
  @IsString()
  @IsOptional()
  singURL?: string;

  @IsBoolean()
  @IsOptional()
  isScrap?: boolean;

  @IsBoolean()
  @IsOptional()
  isPublic?: boolean;

  @IsNumber()
  @IsOptional()
  emotionId?: number;
}

export class UpdateDiaryResponseDto {
  id: number;
  summary: string;
  content: string;
  image: string;
  emotionId: number;
}
