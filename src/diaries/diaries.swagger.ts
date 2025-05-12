import { applyDecorators } from "@nestjs/common"
import { ApiParam, ApiResponse } from "@nestjs/swagger"
import { ApiBody } from "@nestjs/swagger/dist/decorators/api-body.decorator"
import { CreateDiaryDto } from "./dto/createDiary.dto"
import { ApiOperation } from "@nestjs/swagger"
import { UpdateDiaryDto } from "./dto/updateDiary.dto"
export const diariesSwagger = {
  createDiary: () => (
    applyDecorators(
      ApiOperation({ summary: "Create a diary" }),
      ApiBody({ type: CreateDiaryDto }),
      ApiResponse({ status: 201, description: "The diary has been successfully created." }),
      ApiResponse({ status: 400, description: "Bad Request" }),
    )
  ),
  updateDiary: () => (
    applyDecorators(
      ApiParam({ name: "id", type: Number, description: "The id of the diary to update" }),
      ApiOperation({ summary: "Update a diary" }),
      ApiBody({ type: UpdateDiaryDto }),
      ApiResponse({ status: 200, description: "The diary has been successfully updated." }),
      ApiResponse({ status: 400, description: "Bad Request" }),
    )
  ),

  deleteDiary: () => (
    applyDecorators(
      ApiParam({ name: "id", type: Number, description: "The id of the diary to delete" }),
      ApiOperation({ summary: "Delete a diary" }),
      ApiResponse({ status: 200, description: "The diary has been successfully deleted." }),
      ApiResponse({ status: 400, description: "Bad Request" }),
    )
  ),

  getDiaries: () => (
    applyDecorators(
      ApiOperation({ summary: "Get all diaries" }),
      ApiResponse({ status: 200, description: "The diaries have been successfully retrieved." }),
      ApiResponse({ status: 400, description: "Bad Request" }),
    )
  ),

  getDiary: () => (
    applyDecorators(
      ApiParam({ name: "id", type: Number, description: "The id of the diary to get" }),
      ApiOperation({ summary: "Get a diary" }),
      ApiResponse({ status: 200, description: "The diary has been successfully retrieved." }),
      ApiResponse({ status: 400, description: "Bad Request" }),
    )
  ),
  
  getDiaryByDate: () => (
    applyDecorators(
      ApiParam({ name: "startDate", type: Date, description: "The start date of the diary to get" }),
      ApiParam({ name: "endDate", type: Date, description: "The end date of the diary to get" }),
      ApiOperation({ summary: "Get diaries by date range" }),
      ApiResponse({ status: 200, description: "The diaries within date range have been successfully retrieved." }),
      ApiResponse({ status: 400, description: "Bad Request" }),
    )
  ),
}