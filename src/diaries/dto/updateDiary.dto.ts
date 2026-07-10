import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class UpdateDiaryReqDto {
  @IsString()
  @IsNotEmpty({ message: '일기 내용은 필수입니다.' })
  @MaxLength(5000, { message: '일기 내용은 최대 5000자까지 가능합니다.' })
    todayDiary!: string;
}

export class UpdateDiaryResponseDto {
  id!: number;

  summary!: string;

  content!: string;

  image!: string;

  emotionId!: number;
}
