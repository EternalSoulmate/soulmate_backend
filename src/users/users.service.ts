import {
  Injectable,
  UnauthorizedException,
  NotFoundException,
} from "@nestjs/common";
import { User } from "../common/databases/postgre/entity/user.entity";
import { UsersRepository } from "./users.repository";
import {
  CreateUserResDto,
  CreateUserReqDto,
  CreatingUserDto,
} from "./dto/createUser";
import {
  NotGetProviderException,
  UserAlreadyExistsException,
} from "./users.exception";
import * as crypto from "crypto";
import * as bcrypt from "bcryptjs";
import { EmailService } from "../common/email/email.service";
import {
  EmailVerificationResDto,
  SendEmailVerificationCodeResDto,
} from "./dto/emailAvailable";
import { UpdateUserReqDto } from "./dto/updateUser";
import { UpdateUserResDto } from "./dto/updateUser";
import { DeleteUserResDto } from "./dto/deleteUser";
import { RestoreUserResDto } from "./dto/restoreUser";
import { RestoreUserReqDto } from "./dto/restoreUser";
import { TransactionManager } from "../common/databases/postgre/transaction.manager";
import { Provider } from "../common/databases/postgre/entity/socialAuth.entity";
import { S3Connection } from "../common/databases/s3/s3Connect";
import { getConnection } from "typeorm";
@Injectable()
export class UsersService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly emailService: EmailService,
    private readonly transactionManager: TransactionManager,
    private readonly s3Connection: S3Connection
  ) {}

  async findUserById(id: string): Promise<User | null> {
    const user = await this.usersRepository.findUserById(id);
    return user;
  }

  async createUser(
    userDto: CreateUserReqDto,
    userImage: Express.Multer.File,
    local?: {
      password: string;
    },
    social?: {
      provider: Provider;
      socialId: string;
    }
  ): Promise<CreateUserResDto> {
    if (!local && !social) {
      throw new NotGetProviderException();
    }

    const findUser = await this.usersRepository.findUserByEmail(userDto.email);
    if (findUser) {
      throw new UserAlreadyExistsException(); // 여기에서 예외를 던집니다.
    }

    const createdUser = await this.transactionManager.runInTransaction(
      async (entityManager) => {
        await this.s3Connection.connect();
        const userImageUrl = await this.s3Connection.saveUserImage(userImage);

        const userEntity: CreatingUserDto = {
          email: userDto.email,
          name: userDto.name,
          isVerified: false,
          profileImage: userImageUrl,
        };
        const createdUser = await this.usersRepository.createUser(userEntity);
        if (local) {
          const hashedPassword = await this.hashPassword(local.password);
          await this.usersRepository.createLocalAuth(
            createdUser.id,
            hashedPassword
          );
        } else {
          await this.usersRepository.createSocialAuth(
            createdUser.id,
            social.provider,
            social.socialId
          );
        }
        return createdUser;
      }
    );

    await this.sendEmailVerificationCode(createdUser.email);

    return {
      success: true,
      data: {
        email: createdUser.email,
        name: createdUser.name,
      },
    };
  }

  private async hashPassword(password: string): Promise<string> {
    const firstHash: string = crypto
      .createHash("sha256")
      .update(password)
      .digest("hex");
    const saltRounds = parseInt(process.env.JWT_SALT || "10");
    return await bcrypt.hash(firstHash, saltRounds);
  }

  async sendEmailVerificationCode(
    email: string
  ): Promise<SendEmailVerificationCodeResDto> {
    const verificationCode = Math.floor(
      100000 + Math.random() * 900000
    ).toString();

    await this.usersRepository.setEmailVerificationCode(
      email,
      verificationCode
    );
    const textContent = `인증 코드는 ${verificationCode}입니다.\n 인증 코드는 5분간 유효합니다.`;

    await this.emailService.sendEmail(
      email,
      "이메일 인증 메일",
      textContent,
      "text"
    );
    return {
      success: true,
      data: true,
    };
  }

  async verifyEmailVerificationCode(
    email: string,
    verificationCode: string
  ): Promise<EmailVerificationResDto> {
    const storedCode = await this.usersRepository.getEmailVerificationCode(
      email
    );
    const isVerified = storedCode === verificationCode;
    if (!isVerified) {
      throw new UnauthorizedException("이메일 인증 실패");
    }
    await this.usersRepository.updateUserIsVerified(email, true);
    return {
      success: true,
      data: isVerified,
    };
  }

  async updateUser(
    id: string,
    updateData: UpdateUserReqDto
  ): Promise<UpdateUserResDto> {
    const user = await this.usersRepository.findUserById(id);
    if (!user) {
      throw new NotFoundException("유저를 찾을 수 없습니다.");
    }

    // 비밀번호 변경이 있는 경우 해싱 처리
    if (updateData.password) {
      updateData.password = await this.hashPassword(updateData.password);
    }

    // 변경된 필드만 업데이트
    const updatedUser = await this.usersRepository.updateUser(id, updateData);

    return {
      data: {
        email: updatedUser.email,
        name: updatedUser.name,
        profileImage: updatedUser.profileImage,
      },
      success: true,
    };
  }

  async softDeleteUser(id: string): Promise<DeleteUserResDto> {
    const user = await this.usersRepository.findUserById(id);
    if (!user) {
      throw new NotFoundException("유저를 찾을 수 없습니다.");
    }
    const deleteReason = "회원 탈퇴";
    await this.usersRepository.softDeleteUser(user.id, deleteReason);
    return {
      success: true,
      data: true,
    };
  }

  async restoreUser(
    restoreUser: RestoreUserReqDto
  ): Promise<RestoreUserResDto> {
    const user = await this.usersRepository.findUserByEmailWithDeleted(
      restoreUser.email
    );

    if (!user) {
      throw new NotFoundException("이메일을 찾을 수 없습니다.");
    }

    const isPasswordCorrect = await bcrypt.compare(
      crypto.createHash("sha256").update(restoreUser.password).digest("hex"),
      user.localAccount.password
    );

    if (!isPasswordCorrect) {
      throw new UnauthorizedException("비밀번호가 일치하지 않습니다.");
    }
    await this.transactionManager.runInTransaction(async (entityManager) => {
      await entityManager.manager.update(User, user.id, {
        deleteReason: null,
      });
      await entityManager.manager.restore(User, user.id);
    });
    return {
      success: true,
      data: true,
    };
  }
}
