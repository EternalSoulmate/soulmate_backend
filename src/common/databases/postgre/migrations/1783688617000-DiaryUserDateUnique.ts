import { MigrationInterface, QueryRunner } from 'typeorm';

export class DiaryUserDateUnique1783688617000 implements MigrationInterface {
  name = 'DiaryUserDateUnique1783688617000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    // 기존 timestamp 컬럼을 date로 정규화(시간 정보 제거)한 뒤 (userId, date) unique 제약을 추가한다.
    // 동시 요청으로 인해 이미 같은 사용자/날짜에 중복 row가 있다면 이 마이그레이션 실행 전에 수동으로 정리해야 한다.
    await queryRunner.query('ALTER TABLE "diary" ALTER COLUMN "date" TYPE date USING "date"::date');
    await queryRunner.query('ALTER TABLE "diary" ADD CONSTRAINT "UQ_diary_userId_date" UNIQUE ("userId", "date")');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "diary" DROP CONSTRAINT "UQ_diary_userId_date"');
    await queryRunner.query('ALTER TABLE "diary" ALTER COLUMN "date" TYPE TIMESTAMP USING "date"::timestamp');
  }
}
