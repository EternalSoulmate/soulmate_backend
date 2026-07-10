import { MigrationInterface, QueryRunner } from 'typeorm';

export class UserVersionColumn1783689319000 implements MigrationInterface {
  name = 'UserVersionColumn1783689319000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "users" ADD "version" integer NOT NULL DEFAULT 1');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE "users" DROP COLUMN "version"');
  }
}
