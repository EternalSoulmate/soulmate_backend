import { IsDateString, IsNotEmpty, IsString } from 'class-validator';

export class GetDiaryByDateRequestDto {
  @IsNotEmpty()
  @IsDateString()
    startDate!: string;

  @IsNotEmpty()
  @IsDateString()
    endDate!: string;
}

export class getDateDto {
  startDate!: Date;

  endDate!: Date;
}
