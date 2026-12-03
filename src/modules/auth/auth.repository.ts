import { pool } from "../../config/db.js";
import { UserRole } from "../../types/express.js";

export interface UserRecord {
  id: number;
  name: string;
  email: string;
  password: string;
  role: UserRole;
  created_at: Date;
  updated_at: Date;
}

export type PublicUserRecord = Omit<UserRecord, "password">;

export const authRepository = {
  async findByEmail(email: string): Promise<UserRecord | null> {
    const result = await pool.query<UserRecord>(
      `SELECT id, name, email, password, role, created_at, updated_at
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [email],
    );
    return result.rows[0] ?? null;
  },

  async createUser(params: {
    name: string;
    email: string;
    passwordHash: string;
    role: UserRole;
  }): Promise<PublicUserRecord> {
    const result = await pool.query<PublicUserRecord>(
      `INSERT INTO users (name, email, password, role)
       VALUES ($1, $2, $3, $4)
       RETURNING id, name, email, role, created_at, updated_at`,
      [params.name, params.email, params.passwordHash, params.role],
    );

    const user = result.rows[0];
    if (!user) {
      throw new Error("Failed to create user");
    }

    // returning the user without the password field
    return user;
  },
};
