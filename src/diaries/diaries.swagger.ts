import { applyDecorators } from '@nestjs/common';
import { ApiParam, ApiQuery, ApiResponse } from '@nestjs/swagger';
import { ApiBody } from '@nestjs/swagger/dist/decorators/api-body.decorator';
import { CreateDiaryDto } from './dto/createDiary.dto';
import { UpdateDiaryReqDto } from './dto/updateDiary.dto';
import { ApiOperation } from '@nestjs/swagger';
export const diariesSwagger = {
  createDiary: () => (
    applyDecorators(
      ApiOperation({ summary: 'Create a diary' }),
      ApiBody({ type: CreateDiaryDto }),
      ApiResponse({ status: 201, description: 'The diary has been successfully created.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
    )
  ),
  updateDiary: () => (
    applyDecorators(
      ApiParam({ name: 'id', type: Number, description: 'The id of the diary to update' }),
      ApiOperation({ summary: 'Update a diary' }),
      ApiBody({ type: UpdateDiaryReqDto }),
      ApiResponse({ status: 200, description: 'The diary has been successfully updated.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
      ApiResponse({ status: 404, description: 'Diary not found or not owned by the user' }),
    )
  ),

  deleteDiary: () => (
    applyDecorators(
      ApiParam({ name: 'id', type: Number, description: 'The id of the diary to delete' }),
      ApiOperation({ summary: 'Delete a diary' }),
      ApiResponse({ status: 200, description: 'The diary has been successfully deleted.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
      ApiResponse({ status: 404, description: 'Diary not found or not owned by the user' }),
    )
  ),

  getDiaries: () => (
    applyDecorators(
      ApiOperation({ summary: 'Get the current user\'s diaries (paginated)' }),
      ApiQuery({ name: 'page', required: false, type: Number, description: 'Default 1' }),
      ApiQuery({ name: 'limit', required: false, type: Number, description: 'Default 20' }),
      ApiResponse({ status: 200, description: 'The diaries have been successfully retrieved.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
    )
  ),

  getDiary: () => (
    applyDecorators(
      ApiOperation({ summary: 'Get all of the current user\'s diaries (no pagination)' }),
      ApiResponse({ status: 200, description: 'The diary has been successfully retrieved.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
    )
  ),

  getDiaryByDate: () => (
    applyDecorators(
      ApiQuery({ name: 'year', type: Number, description: 'Year, e.g. 2026' }),
      ApiQuery({ name: 'month', type: Number, description: 'Month, 1-12' }),
      ApiOperation({ summary: 'Get a monthly summary (date + emotionData) for the current user' }),
      ApiResponse({ status: 200, description: 'The diaries within the month have been successfully retrieved.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
    )
  ),

  getDiaryByDateDetail: () => (
    applyDecorators(
      ApiQuery({ name: 'year', type: Number, description: 'Year, e.g. 2026' }),
      ApiQuery({ name: 'month', type: Number, description: 'Month, 1-12' }),
      ApiQuery({ name: 'date', type: Number, description: 'Day of month, 1-31' }),
      ApiOperation({ summary: 'Get a single diary by exact date for the current user' }),
      ApiResponse({ status: 200, description: 'The diary for the given date has been successfully retrieved.' }),
      ApiResponse({ status: 400, description: 'Bad Request' }),
      ApiResponse({ status: 404, description: 'Diary not found for the given date' }),
    )
  ),
};