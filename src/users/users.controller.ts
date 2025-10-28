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
} from "@nestjs/common";
import { User } from "../common/databases/postgre/entity/user.entity";
import { UsersService } from "./users.service";
import { GetUser } from "../common/decorators/user.decorator";
import { Body } from "@nestjs/common";
import {
  CreateSocialUserReqDto,
  CreateLocalUserReqDto,
  CreateUserResDto,
} from "./dto/createUser";
import {
  EmailVerificationResDto,
  SendEmailVerificationCodeResDto,
} from "./dto/emailAvailable";
import { AuthGuard } from "../auth/common/auth.guard";
import { UpdateUserReqDto, UpdateUserResDto } from "./dto/updateUser";
import { DeleteUserResDto } from "./dto/deleteUser";
import { RestoreUserReqDto, RestoreUserResDto } from "./dto/restoreUser";
import { FileInterceptor } from "@nestjs/platform-express";

@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  async findOne(@GetUser("id") userId: string): Promise<User> {
    return this.usersService.findUserById(userId);
  }

  @Get("email")
  async sendEmailVerificationCode(
    @Query("email") email: string
  ): Promise<SendEmailVerificationCodeResDto> {
    return this.usersService.sendEmailVerificationCode(email);
  }

  @Post("local")
  @UseInterceptors(FileInterceptor("profileImage"))
  async createLocalUser(
    @Body() user: CreateLocalUserReqDto,
    @UploadedFile() profileImage: Express.Multer.File
  ): Promise<CreateUserResDto> {
    return this.usersService.createUser(user, profileImage, {
      password: user.password,
    });
  }

  @Post("social")
  async createSocialUser(
    @Body() user: CreateSocialUserReqDto,
    @UploadedFile() profileImage: Express.Multer.File
  ): Promise<CreateUserResDto> {
    return this.usersService.createUser(user, profileImage, null, {
      provider: user.provider,
      socialId: user.socialId,
    });
  }

  @Post("email")
  async verifyEmailVerificationCode(
    @Query("email") email: string,
    @Query("verificationCode") verificationCode: string
  ): Promise<EmailVerificationResDto> {
    return this.usersService.verifyEmailVerificationCode(
      email,
      verificationCode
    );
  }

  @UseGuards(AuthGuard)
  @Patch()
  async updateUser(
    @GetUser("id") userId: string,
    @Body() updateUser: UpdateUserReqDto
  ): Promise<UpdateUserResDto> {
    return this.usersService.updateUser(userId, updateUser);
  }

  @Patch("restore")
  async restoreUser(
    @Body() restoreUser: RestoreUserReqDto
  ): Promise<RestoreUserResDto> {
    return this.usersService.restoreUser(restoreUser);
  }

  @UseGuards(AuthGuard)
  @Delete()
  async softDeleteUser(
    @GetUser("id") userId: string
  ): Promise<DeleteUserResDto> {
    return this.usersService.softDeleteUser(userId);
  }
}
