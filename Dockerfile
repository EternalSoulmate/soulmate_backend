# 개발용 (Base) 이미지
FROM node:20-alpine AS development

WORKDIR /usr/src/app

COPY package*.json ./

RUN npm install

COPY . .

VOLUME ["/usr/src/app/node_modules"]

# 빌드 이미지: dist 폴더 생성
FROM development AS build

RUN npm run build

# 프로덕션 이미지: 빌드된 파일만 사용
FROM node:20-alpine AS production

ARG NODE_ENV=production
ENV NODE_ENV=${NODE_ENV}

WORKDIR /usr/src/app

COPY package*.json ./

RUN npm install --only=production

COPY --from=build /usr/src/app/dist ./dist

CMD ["node", "dist/main"]
