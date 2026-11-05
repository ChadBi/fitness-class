import { PrismaClient } from "@prisma/client";

/**
 * Next.js 开发模式会热重载模块，每次都 new PrismaClient 会耗尽连接数，
 * 因此挂到 globalThis 上复用。
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  });

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
