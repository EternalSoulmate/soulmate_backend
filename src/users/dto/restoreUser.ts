import {
  IsEmail,
  MaxLength,
  IsNotEmpty,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';
import { BaseResDto } from '../../common/dto/baseRes.dto';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_POLICY_MESSAGE,
  PASSWORD_REGEX,
} from '../../common/validators/password.policy';

export class RestoreUserReqDto {
  @IsEmail()
  @MaxLength(100)
  @IsNotEmpty()
    email!: string;

  @IsString()
  @MinLength(PASSWORD_MIN_LENGTH, { message: `비밀번호는 최소 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.` })
  @MaxLength(PASSWORD_MAX_LENGTH, { message: `비밀번호는 최대 ${PASSWORD_MAX_LENGTH}자까지 가능합니다.` })
  @Matches(PASSWORD_REGEX, { message: PASSWORD_POLICY_MESSAGE })
  @IsNotEmpty({ message: '비밀번호는 필수입니다.' })
    password!: string;

  @IsString()
  @IsNotEmpty({ message: '인증 코드는 필수입니다.' })
    verificationCode!: string;
}

export class RestoreUserResDto extends BaseResDto<boolean> {
  data!: boolean;
}
