/**
 * 数据库结构安全检查。
 *
 * Prisma 尚不能用 PSL 表达 pgvector 的 HNSW 索引，migrate diff 可能输出
 * DROP INDEX "KbChunk_embedding_hnsw_idx"。该索引由定制迁移维护，不能删。
 *
 * 本脚本：
 * 1. 调用 prisma migrate diff，检查是否出现危险的 HNSW 删除；
 * 2. 如 DATABASE_URL 可连接，再查询 pg_indexes 确认当前库索引存在且定义正确。
 *
 * 注意：migrate status 只说明迁移记录表是否执行，不检测 schema 漂移，两者不能互相替代。
 */
import { execFileSync } from "node:child_process";
import path from "node:path";
import { prisma } from "../src/lib/db";

function fail(message: string): never {
  console.error(`[schema-drift] ${message}`);
  process.exit(1);
}

async function main() {
  let diff = "";
  try {
    diff = execFileSync(
      process.execPath,
      [
        path.resolve("node_modules/prisma/build/index.js"),
        "migrate",
        "diff",
        "--from-schema-datasource",
        "prisma/schema.prisma",
        "--to-schema-datamodel",
        "prisma/schema.prisma",
        "--script",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }
    );
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string };
    // prisma migrate diff 在有差异时仍返回 0；真正执行失败才走这里。
    fail(`无法执行 migrate diff：${err.stderr || err.stdout || String(e)}`);
  }

  const sqlLines = diff
    .split(/\r?\n/)
    .filter((line) => /^\s*(?:DROP|CREATE|ALTER|ADD|DELETE|UPDATE|INSERT)\b/i.test(line));
  const hnswDropPattern =
    /^\s*DROP\s+INDEX\s+(?:IF\s+EXISTS\s+)?"?KbChunk_embedding_hnsw_idx"?\s*;\s*$/i;
  const hnswDrops = sqlLines.filter((line) => hnswDropPattern.test(line));
  if (hnswDrops.length > 0) {
    console.log(`[schema-drift] 已豁免 Prisma 对定制 HNSW 索引的预期 DROP（${hnswDrops.length} 条）`);
  }

  const otherChanges = sqlLines.filter((line) => !hnswDropPattern.test(line));

  if (otherChanges.length > 0) {
    console.error("[schema-drift] 检测到其他结构差异，请在生成迁移前人工核对：");
    console.error(otherChanges.join("\n"));
    process.exitCode = 1;
    return;
  }
  console.log("✓ 未发现需要处理的 Prisma 结构差异（HNSW 定制索引已豁免）");

  try {
    const rows = await prisma.$queryRaw<Array<{ indexdef: string }>>`
      SELECT indexdef FROM pg_indexes
      WHERE schemaname = 'public' AND indexname = 'KbChunk_embedding_hnsw_idx'
    `;
    if (rows.length === 0) {
      console.warn("[schema-drift] 当前数据库尚无 HNSW 索引；部署已有知识库的环境时应确认迁移已创建。");
    } else if (!/USING hnsw/i.test(rows[0]!.indexdef) || !/vector_cosine_ops/i.test(rows[0]!.indexdef)) {
      fail(`HNSW 索引定义异常：${rows[0]!.indexdef}`);
    } else {
      console.log("✓ 当前数据库 HNSW 向量索引存在且使用 vector_cosine_ops");
    }
  } catch (e) {
    console.warn(`[schema-drift] 未连接数据库，跳过在线索引检查：${e instanceof Error ? e.message : e}`);
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
