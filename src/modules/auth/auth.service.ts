import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/AppError.js";
import { authRepository, PublicUserRecord } from "./auth.repository.js";
import { LoginInput, SignupInput } from "./auth.validation.js";
import { UserRole } from "../../types/express.js";

const BCRYPT_SALT_ROUNDS = 10;
const INVALID_CREDENTIALS_MSG = "Invalid email or password";

export interface LoginResponseData {
  token: string;
  user: {
    id: number;
    name: string;
    email: string;
    role: UserRole;
  };
}

export const authService = {
  async signup(input: SignupInput): Promise<PublicUserRecord> {
    const existingUser = await authRepository.findByEmail(input.email);
    if (existingUser) {
      throw new AppError("Email is already registered", 409);
    }

    const passwordHash = await bcrypt.hash(input.password, BCRYPT_SALT_ROUNDS);

    try {
      return await authRepository.createUser({
        name: input.name,
        email: input.email,
        passwordHash,
        role: input.role,
      });
    } catch (err: unknown) {
      if ((err as { code?: string })?.code === "23505") {
        throw new AppError("Email is already registered", 409);
      }
      throw err;
    }
  },

  async login(input: LoginInput): Promise<LoginResponseData> {
    const user = await authRepository.findByEmail(input.email);
    if (!user) {
      throw new AppError(INVALID_CREDENTIALS_MSG, 401);
    }

    const isPasswordValid = await bcrypt.compare(input.password, user.password);
    if (!isPasswordValid) {
      throw new AppError(INVALID_CREDENTIALS_MSG, 401);
    }

    const token = jwt.sign({ id: user.id, role: user.role }, env.JWT_SECRET, {
      expiresIn: env.JWT_EXPIRES_IN as NonNullable<
        jwt.SignOptions["expiresIn"]
      >,
    });

    return {
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
      },
    };
  },
};
