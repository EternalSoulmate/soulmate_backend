import { Injectable } from '@nestjs/common';
import { User } from 'src/common/databases/postgre/entity/user.entity';
import { UsersRepository } from './users.repository';
@Injectable()
export class UsersService {
    constructor(private readonly usersRepository: UsersRepository) {}

    async findOneUser(id: string): Promise<User> {
        const user = await this.usersRepository.findOneUser(id);
        return user;
    }

    async createUser(user: User): Promise<User> {
        return this.usersRepository.createUser(user);
    }

    async updateUser(id: string, user: User): Promise<User> {
        return this.usersRepository.updateUser(id, user);
    }

    async signout(id: string): Promise<void> {
        return this.usersRepository.deleteUser(id);
    }
}
