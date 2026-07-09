import { Injectable, Logger } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';

@Injectable()
export class TransactionManager {
  private readonly logger = new Logger(TransactionManager.name);

  constructor(private readonly dataSource: DataSource) {}

  async runInTransaction<T>(
    operation: (queryRunner: QueryRunner) => Promise<T>,
  ): Promise<T> {
    const queryRunner = this.dataSource.createQueryRunner();
    let isConnected = false;

    try {
      await queryRunner.connect();
      isConnected = true;
      await queryRunner.startTransaction();

      const result = await operation(queryRunner);
      await queryRunner.commitTransaction();

      this.logger.debug('Transaction committed successfully');
      return result;
    } catch (error) {
      try {
        if (queryRunner.isTransactionActive) {
          await queryRunner.rollbackTransaction();
          this.logger.warn('Transaction rolled back due to error');
        }
      } catch (rollbackError) {
        this.logger.error(`Failed to rollback transaction: ${rollbackError}`);
      }
      throw error;
    } finally {
      try {
        if (isConnected) {
          await queryRunner.release();
          this.logger.debug('QueryRunner released');
        }
      } catch (releaseError) {
        this.logger.error(`Failed to release QueryRunner: ${releaseError}`);
      }
    }
  }
} 