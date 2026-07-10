import { IsEmail, IsNotEmpty, IsString, MinLength, IsOptional } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class SignupDto {
  @ApiProperty({
    description: '사용자 이메일',
    example: 'user@example.com',
  })
  @IsEmail()
  @IsNotEmpty()
    email!: string;

  @ApiProperty({
    description: '사용자 비밀번호 (최소 8자)',
    example: 'password123',
  })
  @IsString()
  @IsNotEmpty()
  @MinLength(8)
    password!: string;

  @ApiProperty({
    description: '사용자 이름',
    example: '홍길동',
  })
  @IsString()
  @IsNotEmpty()
    username!: string;

  @ApiProperty({
    description: '사용자 프로필 이미지 URL',
    example: 'https://example.com/profile.jpg',
    required: false,
  })
  @IsString()
  @IsOptional()
    profileImageUrl?: string;
}