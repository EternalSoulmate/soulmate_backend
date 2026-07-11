import { MigrationInterface, QueryRunner } from 'typeorm';

// 이전엔 마이그레이션 3개(User, DiaryUserDateUnique, UserVersionColumn)가 있었지만,
// 최초 마이그레이션이 users 테이블 하나만 만들고 localAuth/socialAuth/diary/emotion은
// 아예 생성하는 마이그레이션이 없었다 — 로컬 개발은 synchronize:true라 늘 자동으로
// 다 만들어져서 이 구멍이 드러나지 않았을 뿐, synchronize:false인 프로덕션에서
// migration:run을 실제로 돌리면 두 번째 마이그레이션(diary 테이블 ALTER)이 diary
// 테이블 자체가 없어 그 자리에서 실패했다. 아직 이 마이그레이션들이 적용된 실제
// 운영 DB가 없다는 걸 확인했으므로(EC2 미구축), 하위호환을 신경 쓸 필요 없이
// 현재 엔티티 상태를 반영한 단일 베이스라인 마이그레이션으로 교체한다.
// (아래 DDL은 실제로 로컬 Postgres에 synchronize:true로 부팅시켜 TypeORM이 생성한
// CREATE TABLE 구문을 그대로 캡처한 것이다 — 엔티티 정의를 손으로 옮겨 적지 않았다.)
export class InitialSchema1742649183737 implements MigrationInterface {
  name = 'InitialSchema1742649183737';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('CREATE EXTENSION IF NOT EXISTS "uuid-ossp"');

    await queryRunner.query(
      'CREATE TABLE "users" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP, "deleteReason" character varying, "id" uuid NOT NULL DEFAULT uuid_generate_v4(), "email" character varying NOT NULL, "name" character varying NOT NULL, "profileImage" character varying, "isVerified" boolean NOT NULL DEFAULT false, "version" integer NOT NULL, CONSTRAINT "UQ_97672ac88f789774dd47f7c8be3" UNIQUE ("email"), CONSTRAINT "PK_a3ffb1c0c8416b9fc6f907b7433" PRIMARY KEY ("id"))',
    );

    await queryRunner.query(
      'CREATE TABLE "localAuth" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP, "deleteReason" character varying, "id" SERIAL NOT NULL, "password" character varying NOT NULL, "userId" uuid NOT NULL, CONSTRAINT "REL_9d0fc8c1e5f8c09344c9c196ad" UNIQUE ("userId"), CONSTRAINT "PK_1e7c21af241c56e5a355d17a3fe" PRIMARY KEY ("id"))',
    );

    await queryRunner.query(
      'CREATE TABLE "socialAuth" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP, "deleteReason" character varying, "id" SERIAL NOT NULL, "socialId" character varying NOT NULL, "provider" character varying NOT NULL, "userId" uuid NOT NULL, CONSTRAINT "REL_86f405c14304ff5c93e5946265" UNIQUE ("userId"), CONSTRAINT "PK_9088988ccc47f851b483338e411" PRIMARY KEY ("id"))',
    );

    await queryRunner.query(
      'CREATE TABLE "diary" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP, "deleteReason" character varying, "id" SERIAL NOT NULL, "date" date NOT NULL, "emotionData" json NOT NULL, "todayDiary" character varying NOT NULL, "advice" character varying NOT NULL, "isScrap" boolean NOT NULL DEFAULT false, "isPublic" boolean NOT NULL DEFAULT true, "singURL" character varying, "image" character varying, "beforeId" integer, "userId" uuid NOT NULL, CONSTRAINT "UQ_59d4bab35be53d97befa932ab3f" UNIQUE ("userId", "date"), CONSTRAINT "PK_7422c55a0908c4271ff1918437d" PRIMARY KEY ("id"))',
    );

    await queryRunner.query(
      "CREATE TYPE \"public\".\"emotion_emotiontype_enum\" AS ENUM('1', '2', '3', '4', '5', '6', '7')",
    );
    await queryRunner.query(
      'CREATE TABLE "emotion" ("createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "deletedAt" TIMESTAMP, "deleteReason" character varying, "id" SERIAL NOT NULL, "emotionType" "public"."emotion_emotiontype_enum" NOT NULL, "imageUrl" character varying NOT NULL, CONSTRAINT "PK_438ccbb44b03e5b3a7667278155" PRIMARY KEY ("id"))',
    );

    await queryRunner.query(
      'ALTER TABLE "localAuth" ADD CONSTRAINT "FK_9d0fc8c1e5f8c09344c9c196ad9" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION',
    );
    await queryRunner.query(
      'ALTER TABLE "socialAuth" ADD CONSTRAINT "FK_86f405c14304ff5c93e59462653" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION',
    );
    await queryRunner.query(
      'ALTER TABLE "diary" ADD CONSTRAINT "FK_bda48d3f2d272ca20f3aa612e5c" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE NO ACTION',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "diary" DROP CONSTRAINT "FK_bda48d3f2d272ca20f3aa612e5c"');
    await queryRunner.query('ALTER TABLE "socialAuth" DROP CONSTRAINT "FK_86f405c14304ff5c93e59462653"');
    await queryRunner.query('ALTER TABLE "localAuth" DROP CONSTRAINT "FK_9d0fc8c1e5f8c09344c9c196ad9"');
    await queryRunner.query('DROP TABLE "emotion"');
    await queryRunner.query('DROP TYPE "public"."emotion_emotiontype_enum"');
    await queryRunner.query('DROP TABLE "diary"');
    await queryRunner.query('DROP TABLE "socialAuth"');
    await queryRunner.query('DROP TABLE "localAuth"');
    await queryRunner.query('DROP TABLE "users"');
  }
}
