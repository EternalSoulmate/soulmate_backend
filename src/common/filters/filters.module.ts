import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { ExceptionsFilter } from './exception.filter';

@Module({
  providers: [
    { provide: APP_FILTER, useClass: ExceptionsFilter },
  ],
})
export class FiltersModule {} 