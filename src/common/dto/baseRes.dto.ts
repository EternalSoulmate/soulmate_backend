import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class BaseResDto<T> {
  @ApiProperty({ example: true })
    success!: boolean;

  @ApiPropertyOptional({ example: '정상적으로 처리되었습니다.' })
    message?: string;

  @ApiPropertyOptional({ example: 'USER_ALREADY_EXISTS' })
    errorCode?: string;

  @ApiPropertyOptional({ example: 400 })
    statusCode?: number;

  @ApiProperty({
    description: '성공 시 데이터, 실패 시 null',
    nullable: true,
    required: false,
  })
    data!: T | null;
}