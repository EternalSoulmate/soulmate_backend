export const usersSwagger = {
    findOne: {
        summary: '유저 조회',
        description: '유저 조회',
        tags: ['users'],
        responses: {
            200: {
                description: '유저 조회 성공',
            },
        },
    },
    createUser: {
        summary: '유저 생성',
        description: '유저 생성',
        tags: ['users'],
        responses: {
            200: {
                description: '유저 생성 성공',
            },
        },
    },
    updateUser: {
        summary: '유저 수정',
        description: '유저 수정',
        tags: ['users'],
        responses: {
            200: {
                description: '유저 수정 성공',
            },
        },
    },
    deleteUser: {
        summary: '유저 삭제',
        description: '유저 삭제',
        tags: ['users'],
        responses: {
            200: {
                description: '유저 삭제 성공',
            },
        },
    },
};