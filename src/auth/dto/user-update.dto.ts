import { IsEmail, IsOptional, IsString, MinLength } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class UserUpdateDto {
  @ApiProperty({
    description: '사용자 이름',
    example: '홍길동',
    required: false,
  })
  @IsString()
  @IsOptional()
    username?: string;

  @ApiProperty({
    description: '사용자 이메일',
    example: 'user@example.com',
    required: false,
  })
  @IsEmail()
  @IsOptional()
    email?: string;

  @ApiProperty({
    description: '사용자 비밀번호 (최소 8자)',
    example: 'password123',
    required: false,
  })
  @IsString()
  @IsOptional()
  @MinLength(8)
    password?: string;

  @ApiProperty({
    description: '프로필 이미지 URL',
    example: 'https://example.com/profile.jpg',
    required: false,
  })
  @IsString()
  @IsOptional()
    profileImageUrl?: string;
} 