import { Body, Controller, Post, Delete, Get, UseGuards, Headers, Param, Query, Res } from '@nestjs/common';
import { LoginDto, TokenInfo } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh.dto';
import { AuthService } from './auth.service';
import { authSwagger } from './common/auth.swagger';
import { AuthGuard } from './common/auth.guard';
import { Response } from 'express';
  
@authSwagger.controller()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @authSwagger.login()
  login(@Body() loginInfo: LoginDto): Promise<TokenInfo> {
    return this.authService.login(loginInfo);
  }

  //https://kauth.kakao.com/oauth/authorize?client_id=2b8a6640e5ad00e2b8143dd8deb5520b&redirect_uri=http://localhost:3000/social-auth/kakao/callback&response_type=code
  // 소셜 로그인 콜백 처리 (코드 값만 반환)// 테스트용 라우터
  @Get('/social-auth/:provider/callback')
  @authSwagger.socialCallback()
  handleSocialCallback(
    @Param('provider') provider: string,
    @Query('code') code: string,
    @Res() res: Response
  ) {
    // 토큰 생성 로직 없이 코드 값만 반환
    return res.json({
      provider,
      code,
      message: '이 코드를 /auth/login API에 전송하세요',
      loginExample: {
        url: '/auth/login',
        method: 'POST',
        body: {
          provider,
          code
        }
      }
    });
  }
    
  @Post('refresh')
  @authSwagger.refresh()
  refresh(@Body() refreshDto: RefreshTokenDto): Promise<TokenInfo> {
    return this.authService.refresh(refreshDto.refreshToken);
  }
  
  @Delete('logout')
  @UseGuards(AuthGuard)
  @authSwagger.logout()
  async logout(
    @Headers('authorization') authHeader: string,
    @Body() refreshDto: RefreshTokenDto
  ): Promise<{ success: boolean }> {
    const token = authHeader?.split(' ')[1];
    await this.authService.logout(token, refreshDto.refreshToken);
    return { success: true };
  }
  
  @Get('email/:email')// 미구현 -> 회원가입쪽에 이동 예정
  @authSwagger.checkEmail()
  async checkEmailAvailability(@Param('email') email: string): Promise<{ available: boolean }> {
    return { available: true };
  }
} 