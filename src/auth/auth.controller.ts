import {
  Body,
  Controller,
  Post,
  Delete,
  Get,
  UseGuards,
  Headers,
  Param,
  Query,
  Res,
} from '@nestjs/common';
import { LoginDto, TokenInfo } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh.dto';
import { SocialCallbackResponseDto, LogoutResponseDto } from './dto/common.dto';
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

  @Get('/social-auth/:provider/callback')
  @authSwagger.socialCallback()
  handleSocialCallback(
    @Param('provider') provider: string,
      @Query('code') code: string,
      @Res() res: Response,
  ): Response<SocialCallbackResponseDto> {
    return res.json({
      provider,
      code,
      message: '이 코드를 /auth/login API에 전송하세요',
      loginExample: {
        url: '/auth/login',
        method: 'POST',
        body: {
          provider,
          code,
        },
      },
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
      @Body() refreshDto: RefreshTokenDto,
  ): Promise<LogoutResponseDto> {
    const token = authHeader?.split(' ')[1];
    await this.authService.logout(token, refreshDto.refreshToken);
    return { success: true };
  }
}
