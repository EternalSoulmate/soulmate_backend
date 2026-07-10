import { UsersService } from '../../users/users.service';
import { faker } from '@faker-js/faker/locale/ko';
import { Injectable } from '@nestjs/common';
import { Command, Positional } from 'nestjs-command';
import { CreateUserReqDto } from 'src/users/dto/createUser';
import { isValidPassword, PASSWORD_MIN_LENGTH } from '../validators/password.policy';

/**
 * faker의 `internet.password({ pattern })` 옵션은 문자열 전체가 아니라 글자
 * 하나하나를 그 정규식으로 검사한다 — `password.policy.ts`의 PASSWORD_REGEX처럼
 * lookahead로 "전체 문자열에 영문+숫자+특수문자가 각각 최소 1개씩 있어야 한다"를
 * 표현하는 정규식을 넘기면, 단일 글자는 이 조건을 만족할 수 없어 실제로는 정책을
 * 절대 만족 못 하는 비밀번호(영문 소문자만)가 나온다. 그래서 정책을 만족하는
 * 문자 클래스(영문/숫자/특수문자)를 직접 조합해서 만든 뒤 isValidPassword()로
 * 실제로 정책을 만족하는지 최종 검증한다.
 */
function generateSeedPassword(): string {
  const letters = faker.internet.password({ length: PASSWORD_MIN_LENGTH - 2, memorable: true });
  const digit = faker.number.int({ min: 0, max: 9 });
  const special = faker.helpers.arrayElement(['!', '@', '#', '$', '%']);
  const password = `${letters}${digit}${special}`;

  if (!isValidPassword(password)) {
    throw new Error(`시딩용 비밀번호 생성 로직이 정책을 만족하지 못했습니다: ${password}`);
  }

  return password;
}

@Injectable()
export class UserSeeding {
  constructor(private readonly userService: UsersService) {}

  @Command({
    command: 'user:seed <count>',
    describe: 'Seed users',
  })
  async userSeeding(
  @Positional({
    name: 'count',
    describe: 'the number of admin users to seed',
    type: 'number',
  })
    count: number,
  ) {
    console.log(`${count}명의 테스트 사용자를 생성합니다...`);

    for (let i = 0; i < count; i++) {
      const user: CreateUserReqDto = {
        email: faker.internet.email(),
        name: faker.person.fullName(),
      };

      try {
        await this.userService.createUser(user, undefined, {
          password: generateSeedPassword(),
        });
        console.log(`[${i + 1}/${count}] 사용자 생성 성공: ${user.email}`);
      } catch (error) {
        console.error(`사용자 생성 실패: ${error}`);
      }
    }

    console.log(`총 ${count}명의 테스트 사용자 생성 완료`);
  }
}
