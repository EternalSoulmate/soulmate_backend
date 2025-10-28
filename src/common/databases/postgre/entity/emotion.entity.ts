import { BaseEntity, Column, Entity, PrimaryGeneratedColumn } from "typeorm";

export enum EmotionType {
    HAPPY = 'happy',
    SAD = 'sad',
    ANGRY = 'angry',
    EXCITED = 'excited',
}
@Entity()
export class Emotion extends BaseEntity {
    @PrimaryGeneratedColumn()
    id: number;

    @Column()
    emotionType: EmotionType;

    @Column()
    imageUrl: string;
}
