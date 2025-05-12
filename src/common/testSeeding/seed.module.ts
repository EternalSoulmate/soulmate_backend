import { Module } from "@nestjs/common";
import { CommandModule, CommandService } from "nestjs-command";
import { UsersModule } from "../../users/users.module";
import { UserSeeding } from "./user.seeding";
import { DatabaseModule } from "../databases/database.module";
import { NestFactory } from "@nestjs/core";

@Module({
  imports: [CommandModule, UsersModule, DatabaseModule],
  providers: [UserSeeding],
})
export class SeedModule {}

async function bootstrap() {
  const app = await NestFactory.createApplicationContext(SeedModule);

  // CommandService 사용 수정
  const commandService = app.get(CommandService);

  // 명령어 구성
  const seedType = process.argv[2];
  const count = process.argv[3] || "1";

  // 명령어 실행 (예: user:seed 10)
  await commandService.exec([`${seedType}:seed`, count]);

  await app.close();
}

if (require.main === module) {
  bootstrap();
}
