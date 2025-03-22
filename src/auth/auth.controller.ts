import { Body, Controller, Post, Delete, Get, UseGuards, Headers, Param } from '@nestjs/common';
import { SocialLoginDto, TokenResponseDto } from './dto/login.dto';
import { RefreshTokenDto } from './dto/refresh.dto';
import { AuthService } from './auth.service';
import { authSwagger } from './common/auth.swagger';
import { AuthGuard } from './common/auth.guard';

@authSwagger.controller()
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @authSwagger.login()
  login(@Body() loginDto: SocialLoginDto): Promise<TokenResponseDto> {
    return this.authService.login(loginDto.provider, loginDto.accessToken);
  }

  @Post('refresh')
  @authSwagger.refresh()
  refresh(@Body() refreshDto: RefreshTokenDto): Promise<TokenResponseDto> {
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
  
  @Get('email/:email')
  @authSwagger.checkEmail()
  async checkEmailAvailability(@Param('email') email: string): Promise<{ available: boolean }> {
    return { available: true };
  }
} 