import { ApiProperty } from '@nestjs/swagger';
import { IsEmail, IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { BaseResDto } from '../../common/dto/baseRes.dto';

export class SendEmailVerificationCodeReqDto {
  @IsEmail()
  @MaxLength(100)
  @IsNotEmpty({ message: '이메일은 필수입니다.' })
    email!: string;
}

export class VerifyEmailCodeReqDto {
  @IsEmail()
  @MaxLength(100)
  @IsNotEmpty({ message: '이메일은 필수입니다.' })
    email!: string;

  @IsString()
  @IsNotEmpty({ message: '인증 코드는 필수입니다.' })
  @MaxLength(20)
    verificationCode!: string;
}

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
