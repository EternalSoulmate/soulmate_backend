import {
  IsEmail,
  MaxLength,
  IsNotEmpty,
  IsString,
  Matches,
  MinLength,
} from 'class-validator';
import { BaseResDto } from '../../common/dto/baseRes.dto';

export class RestoreUserReqDto {
  @IsEmail()
  @MaxLength(100)
  @IsNotEmpty()
    email!: string;

  @IsString()
  @MinLength(8, { message: '비밀번호는 최소 8자 이상이어야 합니다.' })
  @MaxLength(15, { message: '비밀번호는 최대 15자까지 가능합니다.' })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[!@#$%^&*()_+[\]{};':"\\|,.<>/?]).*$/, {
    message: '비밀번호는 영문, 숫자, 특수문자를 포함해야 합니다.',
  })
  @IsNotEmpty({ message: '비밀번호는 필수입니다.' })
    password!: string;

  @IsString()
  @IsNotEmpty({ message: '인증 코드는 필수입니다.' })
    verificationCode!: string;
}

export class RestoreUserResDto extends BaseResDto<boolean> {
  data!: boolean;
}
