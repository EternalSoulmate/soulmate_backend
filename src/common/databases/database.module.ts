import { Global, Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { PostgresConnection } from './postgre/postgre.config';
import { TransactionManager } from './postgre/transaction.manager';
import { RedisConnection } from './redis/redisConnect';
import { S3Connection } from './s3/s3Connect';

@Global()
@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      useFactory: () => {
        const postgresConnection = new PostgresConnection();
        return postgresConnection.getTypeOrmConfig();
      },
    }),
  ],
  providers: [
    PostgresConnection,
    TransactionManager,
    RedisConnection,
    S3Connection,
  ],
  exports: [
    TransactionManager,
    RedisConnection,
    S3Connection,
  ],
})
export class DatabaseModule {} 