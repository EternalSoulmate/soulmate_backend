import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Emotion } from "src/common/databases/postgre/entity/emotion.entity";
import { EmotionController } from "./emotion.controller";
import { EmotionService } from "./emotion.service";
import { EmotionRepository } from "./emotion.repository";
import { AuthModule } from "src/auth/auth.module";

@Module({
    imports: [
        TypeOrmModule.forFeature([Emotion]),
    ],
    controllers: [EmotionController],
    providers: [EmotionService, EmotionRepository],
    exports: [EmotionService]
})
export class EmotionModule {}