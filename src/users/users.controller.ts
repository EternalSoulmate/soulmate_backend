import {
  Controller,
  Post,
  Get,
  Delete,
  UseGuards,
  Query,
  Patch,
} from "@nestjs/common";
import { User } from "../common/databases/postgre/entity/user.entity";
import { UsersService } from "./users.service";
import { GetUser } from "../common/decorators/user.decorator";
import { Body } from "@nestjs/common";
import { CreateUserReqDto, CreateUserResDto } from "./dto/createUser";
import {
  EmailVerificationResDto,
  SendEmailVerificationCodeResDto,
} from "./dto/emailAvailable";
import { AuthGuard } from "../auth/common/auth.guard";
import { UpdateUserReqDto, UpdateUserResDto } from "./dto/updateUser";
import { DeleteUserResDto } from "./dto/deleteUser";
import { RestoreUserReqDto, RestoreUserResDto } from "./dto/restoreUser";

@Controller("users")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @UseGuards(AuthGuard)
  @Get()
  async findOne(@GetUser("id") userId: string): Promise<User> {
    return this.usersService.findUserById(userId);
  }

  @Post()
  async createUser(@Body() user: CreateUserReqDto): Promise<CreateUserResDto> {
    return this.usersService.createUser(user);
  }

  @Get("email") // 인증이 안 되면 토큰 값 못 받음 - 수정
  async sendEmailVerificationCode(
    @Query("email") email: string
  ): Promise<SendEmailVerificationCodeResDto> {
    return this.usersService.sendEmailVerificationCode(email);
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

  @UseGuards(AuthGuard)
  @Delete()
  async softDeleteUser(
    @GetUser("id") userId: string
  ): Promise<DeleteUserResDto> {
    return this.usersService.softDeleteUser(userId);
  }

  @Patch("restore")
  async restoreUser(
    @Body() restoreUser: RestoreUserReqDto
  ): Promise<RestoreUserResDto> {
    return this.usersService.restoreUser(restoreUser);
  }
}
