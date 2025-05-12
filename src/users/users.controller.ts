import { Controller, Post, Get, Put, Delete, Param } from '@nestjs/common';
import { User } from 'src/common/databases/postgre/entity/user.entity';
import { UsersService } from './users.service';
import { GetUser, userGuard } from 'src/common/decorators/user.decorator';
import { Body } from '@nestjs/common';


@userGuard()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}


  @Get()
  async findOne(@GetUser() user: User): Promise<User> {
    return this.usersService.findOneUser(user.id);
  }

  @Post()
  async createUser(@Body() user: User): Promise<User> {
    return this.usersService.createUser(user);
  }

  @Put(':id')
  async updateUser(@GetUser() user:User, @Body() updateUser: User): Promise<User> {
    return this.usersService.updateUser(user.id, updateUser);
  }

  @Delete(':id')
  async signout(@GetUser() user: User): Promise<void> {
    return this.usersService.signout(user.id);
  }

  @Get('email/:email')// 미구현 -> 회원가입쪽에 이동 예정
  async checkEmailAvailability(@Param('email') email: string): Promise<{ available: boolean }> {
    return { available: true };
  }
}
