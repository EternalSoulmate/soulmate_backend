import {
  IsEmail,
  IsString,
  IsNotEmpty,
  MinLength,
  MaxLength,
  Matches,
  IsUrl,
  IsBoolean,
} from "class-validator";
import { Transform } from "class-transformer";
import { BaseResDto } from "../../common/dto/baseRes.dto";
import { ApiProperty } from "@nestjs/swagger";

export class CreateUserReqDto {
  @IsEmail()
  @MaxLength(100)
  @IsNotEmpty({ message: "이메일은 필수입니다." })
  email: string;

  @IsString()
  @MinLength(8, { message: "비밀번호는 최소 8자 이상이어야 합니다." })
  @MaxLength(15, { message: "비밀번호는 최대 15자까지 가능합니다." })
  @Matches(/^(?=.*[A-Za-z])(?=.*\d)(?=.*[!@#$%^&*()_+[\]{};':"\\|,.<>/?]).*$/, {
    message: "비밀번호는 영문, 숫자, 특수문자를 포함해야 합니다.",
  })
  @IsNotEmpty({ message: "비밀번호는 필수입니다." })
  password: string;

  @IsString()
  @MinLength(2, { message: "이름은 최소 2자 이상이어야 합니다." })
  @MaxLength(10, { message: "이름은 최대 10자까지 가능합니다." })
  @Matches(/^[a-zA-Z가-힣0-9]+$/, {
    message: "이름은 특수문자를 제외한 한글, 영문, 숫자만 가능합니다.",
  })
  @IsNotEmpty({ message: "이름은 필수입니다." })
  name: string;

  // 이미지 초기 등록 없이 회원가입 가능 -> undefined, null, '' 일 경우 기본 이미지 넣기
  @IsString()
  @IsUrl({}, { message: "올바른 이미지 주소여야 합니다." })
  @MaxLength(50, { message: "이미지 주소는 50자 이하만 허용됩니다." })
  @Transform(({ value }) => {
    if (value === null || value === undefined || value === "") {
      return "https://defaultImage.png";
    }
    return value;
  })
  profileImage: string;

  // 이메일 인증 후 true로 변경
  @IsBoolean()
  isVerified: boolean = false;
}

export class CreatedUserDto {
  @ApiProperty({ example: "user@example.com" })
  email: string;

  @ApiProperty({ example: "홍길동" })
  name: string;

  @ApiProperty({ example: "https://defaultImage.png" })
  profileImage: string;
}

export class CreateUserResDto extends BaseResDto<CreatedUserDto> {
  @ApiProperty({
    type: CreatedUserDto,
    nullable: true,
    description: "성공 시 유저 정보, 실패 시 null",
    example: {
      email: "user@example.com",
      name: "홍길동",
      profileImage: "https://defaultImage.png",
    },
  })
  data: CreatedUserDto | null;
}
