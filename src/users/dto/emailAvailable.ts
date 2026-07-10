import { ApiProperty } from '@nestjs/swagger';
import { BaseResDto } from '../../common/dto/baseRes.dto';

export class EmailVerificationResDto extends BaseResDto<boolean> {
  @ApiProperty({
    description: '이메일 인증 성공 여부',
    example: true,
  })
    data!: boolean;
}

export class SendEmailVerificationCodeResDto extends BaseResDto<boolean> {
  @ApiProperty({
    description: '이메일 인증 코드 전송 성공 여부',
    example: true,
  })
    data!: boolean;
}
