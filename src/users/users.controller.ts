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
} from '@nestjs/common';
import { User } from '../common/databases/postgre/entity/user.entity';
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
import { UpdateUserReqDto, UpdateUserResDto, ChangePasswordReqDto, ChangePasswordResDto, RequestPasswordResetReqDto, RequestPasswordResetResDto, ResetPasswordReqDto, ResetPasswordResDto } from './dto/updateUser';
import { DeleteUserResDto } from './dto/deleteUser';
import { RestoreUserReqDto, RestoreUserResDto } from './dto/restoreUser';
import { FileInterceptor } from '@nestjs/platform-express';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(AuthGuard)
  @Get()
  async findOne(@GetUser('id') userId: string): Promise<User> {
    const user = await this.usersService.findUserById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    return user;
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
      fileFilter: (req, file, callback) => {
        if (!file.mimetype.match(/image\/(jpeg|png|jpg|gif|webp)/)) {
          return callback(new Error('Only image files are allowed'), false);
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
      fileFilter: (req, file, callback) => {
        if (!file.mimetype.match(/image\/(jpeg|png|jpg|gif|webp)/)) {
          return callback(new Error('Only image files are allowed'), false);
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
