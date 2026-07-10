import {
  IsEmail,
  IsString,
  IsNotEmpty,
  MinLength,
  MaxLength,
  IsEnum,
  Matches,
} from 'class-validator';
import { BaseResDto } from '../../common/dto/baseRes.dto';
import { ApiProperty } from '@nestjs/swagger';
import { Provider } from 'src/common/databases/postgre/entity/socialAuth.entity';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  PASSWORD_REGEX,
} from 'src/common/validators/password.policy';

export class CreateUserReqDto {
  @IsEmail()
  @MaxLength(100)
  @IsNotEmpty({ message: '이메일은 필수입니다.' })
    email!: string;

  @IsString()
  @MinLength(2, { message: '이름은 최소 2자 이상이어야 합니다.' })
  @MaxLength(10, { message: '이름은 최대 10자까지 가능합니다.' })
  @Matches(/^[a-zA-Z가-힣0-9]+$/, {
    message: '이름은 특수문자를 제외한 한글, 영문, 숫자만 가능합니다.',
  })
  @IsNotEmpty({ message: '이름은 필수입니다.' })
    name!: string;
}

export class CreateSocialUserReqDto extends CreateUserReqDto {
  @IsString()
  @IsNotEmpty({ message: '소셜 아이디는 필수입니다.' })
  @MaxLength(30, { message: '소셜 아이디는 30자 이하만 허용됩니다.' })
    socialId!: string;

  @IsString()
  @IsNotEmpty({ message: '소셜 프로바이더는 필수입니다.' })
  @IsEnum(Provider, { message: '소셜 프로바이더는 올바른 값이어야 합니다.' })
    provider!: Provider;
}

export class CreateLocalUserReqDto extends CreateUserReqDto {
  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: `비밀번호는 최대 ${PASSWORD_MAX_LENGTH}자까지 가능합니다.` })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  @IsNotEmpty({ message: '비밀번호는 필수입니다.' })
    password!: string;
}
export class CreatedUserDto {
  @ApiProperty({ example: 'user-id-123' })
    id!: string;

  @ApiProperty({ example: 'user@example.com' })
    email!: string;

  @ApiProperty({ example: '홍길동' })
    name!: string;

  @ApiProperty({ example: 'https://defaultImage.png' })
    profileImage!: string;
}

export class CreateUserResDto extends BaseResDto<CreatedUserDto> {
  @ApiProperty({
    type: CreatedUserDto,
    nullable: true,
    description: '성공 시 유저 정보, 실패 시 null',
    example: {
      email: 'user@example.com',
      name: '홍길동',
      profileImage: 'https://defaultImage.png',
    },
  })
    data!: CreatedUserDto;
}

export class CreatingUserDto {
  @ApiProperty({ example: 'user@example.com' })
    email!: string;

  @ApiProperty({ example: '홍길동' })
    name!: string;

  @ApiProperty({ example: 'https://defaultImage.png' })
    profileImage!: string;

  @ApiProperty({ example: false })
    isVerified!: boolean;
}
