import { InjectRepository } from "@nestjs/typeorm";
import { User } from "src/common/databases/postgre/entity/user.entity";
import { Repository } from "typeorm";

export class UsersRepository {
    constructor(
        @InjectRepository(User)
        private userRepository: Repository<User>,
    ) {}

    async findOneUser(id: string): Promise<User> {
        const user = await this.userRepository.findOne({ where: { id } });
        return user;
    }

    async createUser(user: User): Promise<User> {
        const newUser = this.userRepository.create(user);
        return this.userRepository.save(newUser);
    }

    async updateUser(id: string, user: User): Promise<User> {
        await this.userRepository.update(id, user);
        return this.userRepository.findOne({ where: { id } });
    }

    async deleteUser(id: string): Promise<void> {
        await this.userRepository.delete(id);
    }

    
}   

