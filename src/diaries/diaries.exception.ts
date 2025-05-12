import { HttpStatus } from "@nestjs/common";

import { HttpException } from "@nestjs/common";

export class DiariesException {
    static DiaryNotFound(): HttpException {
        return new HttpException("일기를 찾을 수 없습니다.", HttpStatus.NOT_FOUND);
    }

    static DiaryAlreadyExistsSameDate(): HttpException {
        return new HttpException("동일한 날짜의 일기가 있습니다.", HttpStatus.BAD_REQUEST);
    }
    static DiaryNotCreated(): HttpException {
        return new HttpException("일기를 생성할 수 없습니다.", HttpStatus.BAD_REQUEST);
    }
    static DiaryNotUpdated(): HttpException {
        return new HttpException("일기를 수정할 수 없습니다.", HttpStatus.BAD_REQUEST);
    }
    static DiaryNotDeleted(): HttpException {
        return new HttpException("일기를 삭제할 수 없습니다.", HttpStatus.BAD_REQUEST);
    }
    static InvalidDate(): HttpException {
        return new HttpException("유효하지 않은 날짜입니다.", HttpStatus.BAD_REQUEST);
    }
    static InvalidDateRange(): HttpException {
        return new HttpException("유효하지 않은 날짜 범위입니다.", HttpStatus.BAD_REQUEST);
    }
    static InvalidEndDate(): HttpException {
        return new HttpException("현재 날짜 이전의 날짜를 입력해주세요.", HttpStatus.BAD_REQUEST);
    }
}