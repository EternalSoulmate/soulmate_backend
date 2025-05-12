import { IsDateString, IsNotEmpty, IsString } from "class-validator";

export class GetDiaryByDateRequestDto {
  @IsString()
  @IsNotEmpty()
  @IsDateString()
  startDate: string;

  @IsString()
  @IsNotEmpty()
  @IsDateString()
  endDate: string;
}

export class getDateDto {
  startDate: Date;
  endDate: Date;
}