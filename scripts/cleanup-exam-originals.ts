/**
 * v2 迁移后的磁盘清理：解析成功的资料原件已无用途，只保留 textContent。
 * 同时清掉上传中断留下的孤儿 .part 分片。
 * 运行：npm run cleanup:exam-originals（部署后执行一次即可，重复执行安全）
 */
import fs from "node:fs";
import { prisma } from "../src/lib/db";
import { examMaterialsDir, removeFile, resolveMediaPath } from "../src/lib/media";

async function main() {
  const rows = await prisma.examMaterial.findMany({
    where: { status: "PARSED", relPath: { not: null } },
    select: { id: true, fileName: true, relPath: true, textContent: true },
  });

  let deleted = 0;
  let skipped = 0;
  for (const m of rows) {
    // 没有全文文本的历史数据不能删原件，否则内容永久丢失
    if (!m.textContent) {
      skipped++;
      continue;
    }
    if (m.relPath) await removeFile(resolveMediaPath(m.relPath));
    await prisma.examMaterial.update({ where: { id: m.id }, data: { relPath: null } });
    deleted++;
  }

  const uploading = await prisma.examMaterial.findMany({
    where: { status: "UPLOADING" },
    select: { id: true },
  });
  const active = new Set(uploading.map((u) => u.id));
  let parts = 0;
  try {
    const dir = examMaterialsDir();
    for (const name of await fs.promises.readdir(dir)) {
      if (!name.endsWith(".part")) continue;
      const id = name.slice(0, -5);
      if (!active.has(id)) {
        await removeFile(`${dir}/${name}`);
        parts++;
      }
    }
  } catch {
    /* 目录不存在时无需清理 */
  }

  console.log(`清理完成：删除原件 ${deleted} 份，孤儿分片 ${parts} 个，保留 ${skipped} 份（缺全文文本，需重新上传）`);
  await prisma.$disconnect();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
});
