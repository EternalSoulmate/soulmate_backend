import {
  Controller,
  Post,
  Get,
  Delete,
  UseGuards,
  Query,
  Patch,
  UseInterceptors,
  UploadedFile,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { UsersService } from './users.service';
import { GetUser } from '../common/decorators/user.decorator';
import { Body } from '@nestjs/common';
import {
  CreateSocialUserReqDto,
  CreateLocalUserReqDto,
  CreateUserResDto,
} from './dto/createUser';
import {
  EmailVerificationResDto,
  SendEmailVerificationCodeResDto,
  SendEmailVerificationCodeReqDto,
  VerifyEmailCodeReqDto,
} from './dto/emailAvailable';
import { AuthGuard } from '../auth/common/auth.guard';
import { UpdateUserReqDto, UpdateUserResDto, ChangePasswordReqDto, ChangePasswordResDto, RequestPasswordResetReqDto, RequestPasswordResetResDto, ResetPasswordReqDto, ResetPasswordResDto, UserProfileResDto } from './dto/updateUser';
import { DeleteUserResDto } from './dto/deleteUser';
import { RestoreUserReqDto, RestoreUserResDto } from './dto/restoreUser';
import { FileInterceptor } from '@nestjs/platform-express';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(AuthGuard)
  @Get()
  async findOne(@GetUser('id') userId: string): Promise<UserProfileResDto> {
    const user = await this.usersService.findUserById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    // findUserById가 로드하는 localAccount 관계에는 비밀번호 bcrypt 해시가,
    // socialAccount에는 socialId가 들어있다. User 엔티티를 그대로 반환하면
    // 그게 다 JSON 응답에 노출되므로, 안전한 필드만 명시적으로 골라 반환한다.
    return {
      id: user.id,
      email: user.email,
      name: user.name,
      profileImage: user.profileImage ?? null,
      isVerified: user.isVerified,
    };
  }

  @Get('email')
  async sendEmailVerificationCode(
    @Query() query: SendEmailVerificationCodeReqDto,
  ): Promise<SendEmailVerificationCodeResDto> {
    return this.usersService.sendEmailVerificationCode(query.email);
  }

  @Post('local')
  @UseInterceptors(
    FileInterceptor('profileImage', {
      limits: {
        fileSize: 5 * 1024 * 1024, // 5MB
      },
      // 일반 Error를 던지면 전역 예외 필터가 HttpException으로 인식하지 못해
      // 잘못된 클라이언트 입력(파일 타입 오류)인데도 500으로 응답하고 있었다.
      fileFilter: (req, file, callback) => {
        if (!file.mimetype.match(/image\/(jpeg|png|jpg|gif|webp)/)) {
          return callback(new BadRequestException('이미지 파일만 업로드할 수 있습니다.'), false);
        }
        callback(null, true);
      },
    }),
  )
  async createLocalUser(
    @Body() user: CreateLocalUserReqDto,
      @UploadedFile() profileImage: Express.Multer.File,
  ): Promise<CreateUserResDto> {
    return this.usersService.createUser(user, profileImage, {
      password: user.password,
    });
  }

  @Post('social')
  @UseInterceptors(
    FileInterceptor('profileImage', {
      limits: {
        fileSize: 5 * 1024 * 1024, // 5MB
      },
      // 일반 Error를 던지면 전역 예외 필터가 HttpException으로 인식하지 못해
      // 잘못된 클라이언트 입력(파일 타입 오류)인데도 500으로 응답하고 있었다.
      fileFilter: (req, file, callback) => {
        if (!file.mimetype.match(/image\/(jpeg|png|jpg|gif|webp)/)) {
          return callback(new BadRequestException('이미지 파일만 업로드할 수 있습니다.'), false);
        }
        callback(null, true);
      },
    }),
  )
  async createSocialUser(
    @Body() user: CreateSocialUserReqDto,
      @UploadedFile() profileImage: Express.Multer.File,
  ): Promise<CreateUserResDto> {
    return this.usersService.createUser(user, profileImage, undefined, {
      provider: user.provider,
      socialId: user.socialId,
    });
  }

  @Post('email')
  async verifyEmailVerificationCode(
    @Query() query: VerifyEmailCodeReqDto,
  ): Promise<EmailVerificationResDto> {
    return this.usersService.verifyEmailVerificationCode(
      query.email,
      query.verificationCode,
    );
  }

  @UseGuards(AuthGuard)
  @Patch()
  async updateUser(
    @GetUser('id') userId: string,
      @Body() updateUser: UpdateUserReqDto,
  ): Promise<UpdateUserResDto> {
    return this.usersService.updateUser(userId, updateUser);
  }

  @UseGuards(AuthGuard)
  @Post('change-password')
  async changePassword(
    @GetUser('id') userId: string,
      @Body() changePasswordDto: ChangePasswordReqDto,
  ): Promise<ChangePasswordResDto> {
    return this.usersService.changePassword(
      userId,
      changePasswordDto.currentPassword,
      changePasswordDto.newPassword,
    );
  }

  @Post('request-password-reset')
  async requestPasswordReset(
    @Body() requestResetDto: RequestPasswordResetReqDto,
  ): Promise<RequestPasswordResetResDto> {
    return this.usersService.requestPasswordReset(requestResetDto.email);
  }

  @Post('reset-password')
  async resetPassword(
    @Body() resetPasswordDto: ResetPasswordReqDto,
  ): Promise<ResetPasswordResDto> {
    return this.usersService.resetPassword(
      resetPasswordDto.token,
      resetPasswordDto.newPassword,
    );
  }

  @Patch('restore')
  async restoreUser(
    @Body() restoreUser: RestoreUserReqDto,
  ): Promise<RestoreUserResDto> {
    // 추가 보안: 이메일 인증 코드 검증 필요
    // 실제 운영에서는 추가 인증 레벨이 필요함
    return this.usersService.restoreUser(restoreUser);
  }

  @UseGuards(AuthGuard)
  @Delete()
  async softDeleteUser(
    @GetUser('id') userId: string,
  ): Promise<DeleteUserResDto> {
    return this.usersService.softDeleteUser(userId);
  }
}
