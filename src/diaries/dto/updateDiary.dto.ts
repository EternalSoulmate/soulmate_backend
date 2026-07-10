import { IsBoolean, IsNumber } from 'class-validator';

import { IsOptional } from 'class-validator';

import { IsString } from 'class-validator';



export class UpdateDiaryResponseDto {
  id!: number;

  summary!: string;

  content!: string;

  image!: string;

  emotionId!: number;
}
