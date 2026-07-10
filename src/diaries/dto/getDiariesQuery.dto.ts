import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

// 예전엔 @Query('page') page?: string 처럼 원시 문자열로 받아 parseInt()만 거쳤는데,
// 숫자가 아닌 문자열은 NaN이 되고 NaN에 대한 비교는 항상 false라 범위 검증을
// 그냥 통과해버렸다 — DTO 레벨에서 @IsInt()로 막는다.
export class GetDiariesQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
    page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
    limit?: number;
}

export class GetDiaryByMonthQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(2000)
  @Max(2100)
    year!: number;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(12)
    month!: number;
}

export class GetDiaryByDateQueryDto extends GetDiaryByMonthQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(31)
    date!: number;
}
