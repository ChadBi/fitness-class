/**
 * 轻量 .env 加载器：仅在文件存在时读取，且不覆盖已存在的进程环境变量。
 * CI 通常直接注入 DATABASE_URL / AUTH_SECRET，不应强制要求提交 .env 文件。
 * 复杂引号、变量展开仍以 Prisma/Next 的正式 env 加载逻辑为准；这里只服务测试脚本。
 */
import fs from "node:fs";
import path from "node:path";

export function loadTestEnv(file = path.resolve(process.cwd(), ".env")): void {
  if (!fs.existsSync(file)) return;
  for (const rawLine of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
    if (!/^[A-Z_][A-Z0-9_]*$/i.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
}
