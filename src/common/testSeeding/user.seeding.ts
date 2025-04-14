import { UsersService } from "../../users/users.service";
import { faker } from "@faker-js/faker/locale/ko";
import { Injectable } from "@nestjs/common";
import { Command, Positional } from "nestjs-command";
import { CreateUserReqDto } from "src/users/dto/createUser";

@Injectable()
export class UserSeeding {
  constructor(private readonly userService: UsersService) {}

  @Command({
    command: "user:seed <count>",
    describe: "Seed users",
  })
  async userSeeding(
    @Positional({
      name: "count",
      describe: "the number of admin users to seed",
      type: "number",
    })
    count: number
  ) {
    console.log(`${count}명의 테스트 사용자를 생성합니다...`);

    for (let i = 0; i < count; i++) {
      const user: CreateUserReqDto = {
        email: faker.internet.email(),
        password: faker.internet.password({
          length: 10,
          memorable: true,
          pattern:
            /^(?=.*[A-Za-z])(?=.*\d)(?=.*[!@#$%^&*])[A-Za-z\d!@#$%^&*]{8,15}$/,
        }),
        name: faker.person.fullName(),
        profileImage: faker.image.avatar(),
        isVerified: false, // default false
      };

      try {
        await this.userService.createUser(user);
        console.log(`[${i + 1}/${count}] 사용자 생성 성공: ${user.email}`);
      } catch (error) {
        console.error(`사용자 생성 실패: ${error}`);
      }
    }

    console.log(`총 ${count}명의 테스트 사용자 생성 완료`);
  }
}
