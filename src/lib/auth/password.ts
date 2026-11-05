import bcrypt from "bcryptjs";

const ROUNDS = 10;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, ROUNDS);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/**
 * 学生初始密码 = 学号后六位。
 * 学号不足 6 位时用整个学号（实际不会出现，兜底避免返回空串导致所有人都能登录）。
 */
export function initialPasswordFor(studentNo: string): string {
  const s = String(studentNo).trim();
  return s.length > 6 ? s.slice(-6) : s;
}

/** 教师初始密码（学校惯例） */
export const TEACHER_INITIAL_PASSWORD = "jndx123456";
