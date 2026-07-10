import {
  IsEmail,
  IsString,
  IsOptional,
  MinLength,
  MaxLength,
  Matches,
  IsUrl,
  IsBoolean,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { BaseResDto } from '../../common/dto/baseRes.dto';
import { ApiProperty } from '@nestjs/swagger';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  PASSWORD_REGEX,
} from '../../common/validators/password.policy';

export class UpdateUserReqDto {
  @IsOptional()
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: `비밀번호는 최대 ${PASSWORD_MAX_LENGTH}자까지 가능합니다.` })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
    currentPassword?: string;

  @IsOptional()
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: `비밀번호는 최대 ${PASSWORD_MAX_LENGTH}자까지 가능합니다.` })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
    newPassword?: string;

  @IsOptional()
  @IsString()
  @MinLength(2, { message: '이름은 최소 2자 이상이어야 합니다.' })
  @MaxLength(10, { message: '이름은 최대 10자까지 가능합니다.' })
  @Matches(/^[a-zA-Z가-힣0-9]+$/, {
    message: '이름은 특수문자를 제외한 한글, 영문, 숫자만 가능합니다.',
  })
    name?: string;

  @IsOptional()
  @IsString()
  @IsUrl({}, { message: '올바른 이미지 주소여야 합니다.' })
  @MaxLength(50, { message: '이미지 주소는 50자 이하만 허용됩니다.' })
  @Transform(({ value }) => {
    if (value === null || value === undefined || value === '') {
      return 'https://defaultImage.png';
    }
    return value;
  })
    profileImage?: string;
}

export class UpdatedUserDto {
  @ApiProperty({ example: 'user@example.com' })
    email!: string;

  @ApiProperty({ example: '홍길동' })
    name!: string;

  @ApiProperty({ example: 'https://defaultImage.png' })
    profileImage!: string;
}

export class UpdateUserResDto extends BaseResDto<UpdatedUserDto> {
  @ApiProperty({
    type: UpdatedUserDto,
    nullable: true,
    description: '성공 시 업데이트된 유저 정보, 실패 시 null',
    example: {
      email: 'user@example.com',
      name: '홍길동',
      profileImage: 'https://defaultImage.png',
    },
  })
    data!: UpdatedUserDto;
}

export class ChangePasswordReqDto {
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
    currentPassword!: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: `비밀번호는 최대 ${PASSWORD_MAX_LENGTH}자까지 가능합니다.` })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
    newPassword!: string;
}

export class ChangePasswordResDto extends BaseResDto<boolean> {
  @ApiProperty({
    example: true,
    description: '비밀번호 변경 성공 여부',
  })
    data!: boolean;
}

export class RequestPasswordResetReqDto {
  @IsEmail()
  @IsString()
    email!: string;
}

export class RequestPasswordResetResDto extends BaseResDto<boolean> {
  @ApiProperty({
    example: true,
    description: '비밀번호 재설정 이메일 발송 성공 여부',
  })
    data!: boolean;
}

export class ResetPasswordReqDto {
  @IsString()
    token!: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: `비밀번호는 최대 ${PASSWORD_MAX_LENGTH}자까지 가능합니다.` })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
    newPassword!: string;
}

export class ResetPasswordResDto extends BaseResDto<boolean> {
  @ApiProperty({
    example: true,
    description: '비밀번호 재설정 성공 여부',
  })
    data!: boolean;
}
