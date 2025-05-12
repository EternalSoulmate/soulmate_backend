import { fakerKO as faker } from "@faker-js/faker";
import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import * as request from "supertest";
import { AppModule } from "src/app.module";
import { UserAlreadyExistsException } from "src/users/users.exception";
import { UsersRepository } from "src/users/users.repository";
import { UsersService } from "src/users/users.service";
import { User } from "src/common/databases/postgre/entity/user.entity";
import dataSource from "src/common/databases/postgre/postgre.config";
// -------------------------- UNIT TEST -------------------------- //

const mockUser = {
  id: faker.string.uuid(),
  email: faker.internet.email(),
  name: faker.person.fullName(),
  profileImage: faker.image.urlLoremFlickr({ category: "person" }),
  password: faker.internet.password(),
  isVerified: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  deleteReason: null,
};

describe("UsersService - unitTest - createUser", () => {
  let usersService: UsersService;
  let usersRepository: jest.Mocked<UsersRepository>;
  let moduleReference: TestingModule;

  const mockUsersRepository = {
    findUserByEmail: jest.fn(),
    createUser: jest.fn(),
  };

  beforeEach(async () => {
    faker.seed(1234);
    moduleReference = await Test.createTestingModule({
      providers: [
        UsersService,
        {
          provide: UsersRepository,
          useValue: mockUsersRepository,
        },
      ],
    }).compile();

    usersService = moduleReference.get(UsersService);
    usersRepository = moduleReference.get(UsersRepository);

    mockUsersRepository.findUserByEmail.mockReset();
    mockUsersRepository.createUser.mockReset();

    jest
      .spyOn(usersService as any, "hashPassword")
      .mockResolvedValue(mockUser.password);
    jest
      .spyOn(usersService as any, "sendEmailVerificationCode")
      .mockResolvedValue(mockUser.email);
  });

  const setupCreateSuccess = async () => {
    usersRepository.findUserByEmail.mockResolvedValue(null);
    usersRepository.createUser.mockResolvedValue(mockUser);
    return await usersService.createUser(mockUser);
  };

  it("should return success true when user is created", async () => {
    const result = await setupCreateSuccess();
    expect(result.success).toBe(true);
  });

  it("should return created user info", async () => {
    const result = await setupCreateSuccess();
    expect(result.data).toEqual({
      email: mockUser.email,
      name: mockUser.name,
      profileImage: mockUser.profileImage,
    });
  });

  it("should throw UserAlreadyExistsException when email is duplicated", async () => {
    usersRepository.findUserByEmail.mockResolvedValue(mockUser);
    await expect(usersService.createUser(mockUser)).rejects.toThrow(
      UserAlreadyExistsException
    );
  });

  it("should call hashPassword with correct password", async () => {
    await setupCreateSuccess();
    expect(usersService["hashPassword"]).toHaveBeenCalledWith(
      mockUser.password
    );
    expect(usersService["hashPassword"]).toHaveBeenCalledTimes(1);
  });

  it("should call sendEmailVerificationCode with correct email", async () => {
    await setupCreateSuccess();
    expect(usersService["sendEmailVerificationCode"]).toHaveBeenCalledWith(
      mockUser.email
    );
    expect(usersService["sendEmailVerificationCode"]).toHaveBeenCalledTimes(1);
  });
});

// ------------------------ INTEGRATION TEST ------------------------

const integrationUser = {
  id: faker.string.uuid(),
  email: faker.internet.email(),
  name: faker.person.fullName(),
  profileImage: faker.image.urlLoremFlickr({ category: "person" }),
  password: faker.internet.password(),
  isVerified: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  deleteReason: null,
};

describe("UsersService - Integration", () => {
  let usersService: UsersService;

  beforeAll(async () => {
    faker.seed(1234);
    await dataSource.initialize();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      providers: [UsersService, UsersRepository],
    }).compile();

    usersService = moduleFixture.get(UsersService);
  });

  afterEach(async () => {
    await dataSource.getRepository(User).delete({});
  });

  afterAll(async () => {
    await dataSource.destroy();
  });

  it("should create user successfully", async () => {
    const result = await usersService.createUser({
      ...integrationUser,
    });
    expect(result.success).toBe(true);
    expect(result.data.email).toBe(integrationUser.email);
  });

  it("should throw when user email is duplicated", async () => {
    await usersService.createUser({
      ...integrationUser,
    });
    await expect(usersService.createUser(integrationUser)).rejects.toThrow();
  });
});

// ------------------------ E2E TEST ------------------------

const fakeUser = () => ({
  id: faker.string.uuid(),
  email: faker.internet.email(),
  name: faker.person.fullName(),
  profileImage: faker.image.urlLoremFlickr({ category: "person" }),
  password: faker.internet.password(),
  isVerified: false,
  createdAt: new Date(),
  updatedAt: new Date(),
  deletedAt: null,
  deleteReason: null,
});

describe("UsersController (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    faker.seed(1234);
    await dataSource.initialize();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true }));
    await app.init();
  });

  afterEach(async () => {
    await dataSource.getRepository(User).delete({});
  });

  afterAll(async () => {
    await app.close();
  });

  it("/users POST → 201 (성공)", async () => {
    const user = fakeUser();
    const res = await request(app.getHttpServer()).post("/users").send(user);

    expect(res.statusCode).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      email: user.email,
      name: user.name,
    });
  });

  it("/users POST → 409 (중복 이메일)", async () => {
    const user = fakeUser();
    await request(app.getHttpServer()).post("/users").send(user);

    const res = await request(app.getHttpServer()).post("/users").send(user);

    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/이미 존재하는 이메일/);
  });

  it("/users POST → 400 (유효성 실패 - 이메일 없음)", async () => {
    const user = fakeUser();
    delete user.email;

    const res = await request(app.getHttpServer()).post("/users").send(user);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toContain("email");
  });

  it("/users POST → 400 (유효성 실패 - 비밀번호 짧음)", async () => {
    const user = fakeUser();
    user.password = "123";

    const res = await request(app.getHttpServer()).post("/users").send(user);

    expect(res.statusCode).toBe(400);
    expect(res.body.message).toContain("password");
  });
});
