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

  // 실제 이미지 URL은 S3Connection.saveUserImage가 만드는
  // `https://{bucket}.s3.{region}.amazonaws.com/users/{timestamp}-{uuid}.{ext}`
  // 형태라 짧은 버킷 이름이어도 100자를 훌쩍 넘는다. 50자 제한이면 서버가 발급한
  // 자기 프로필 이미지 URL을 그대로 재전송하는 정상 요청까지 거부됐다.
  @IsOptional()
  @IsString()
  @IsUrl({}, { message: '올바른 이미지 주소여야 합니다.' })
  @MaxLength(500, { message: '이미지 주소는 500자 이하만 허용됩니다.' })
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

// GET /users가 User 엔티티를 그대로 반환하면 findUserById가 항상 로드하는
// localAccount 관계(비밀번호 bcrypt 해시 포함)와 socialAccount의 socialId가
// 그대로 JSON 응답에 노출된다. 안전한 필드만 명시적으로 선택하는 응답 DTO로 감싼다.
export class UserProfileResDto {
  @ApiProperty({ example: 'user-id-123' })
    id!: string;

  @ApiProperty({ example: 'user@example.com' })
    email!: string;

  @ApiProperty({ example: '홍길동' })
    name!: string;

  @ApiProperty({ example: 'https://defaultImage.png', nullable: true })
    profileImage!: string | null;

  @ApiProperty({ example: true })
    isVerified!: boolean;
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
