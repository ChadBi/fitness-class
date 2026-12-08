/**
 * v2 迁移前的历史资料：PARSED 但 relPath 仍指向卷里的原件。
 * 生产 runner 镜像不带 scripts/tsx，所以不依赖一次性脚本，
 * 而是在教师首次打开工作台时按 teacherId 惰性清理（删文件、置 null）。
 */
import { prisma } from "@/lib/db";
import { removeFile, resolveMediaPath } from "@/lib/media";

const cleaned = new Set<string>();

export async function cleanupLegacyOriginals(teacherId: string): Promise<number> {
  if (cleaned.has(teacherId)) return 0;

  const rows = await prisma.kbDocument.findMany({
    where: { ownerId: teacherId, status: "PARSED", relPath: { not: null } },
    select: { id: true, relPath: true, textContent: true },
  });

  let removed = 0;
  for (const m of rows) {
    // 没有全文文本的历史数据不能删原件，否则内容永久丢失
    if (!m.textContent || !m.relPath) continue;
    await removeFile(resolveMediaPath(m.relPath));
    await prisma.kbDocument.update({ where: { id: m.id }, data: { relPath: null } });
    removed++;
  }

  cleaned.add(teacherId);
  return removed;
}
