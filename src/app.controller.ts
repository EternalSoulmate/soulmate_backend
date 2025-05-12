import { Controller, Get } from "@nestjs/common";
import { AppService } from "./app.service";
import { ApiOperation, ApiResponse, ApiTags } from "@nestjs/swagger";

@ApiTags("시스템")
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get()
  @ApiOperation({
    summary: "서버 상태 확인",
    description: "서버가 정상적으로 동작하는지 확인합니다.",
  })
  @ApiResponse({ status: 200, description: "서버가 정상적으로 동작 중입니다." })
  getHello(): string {
    return this.appService.getHello();
  }
}
