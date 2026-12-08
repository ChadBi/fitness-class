/** 管理员端公共知识库页面：仅维护 PUBLIC 文档，严禁查看教师私有资料。 */
import { AppShell } from "@/components/app-shell";
import { KbManager, type KbDocView } from "@/components/kb/kb-manager";
import { requireAdminPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { embeddingConfig } from "@/lib/kb/embedding";
import { adminNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

const TIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default async function AdminKbPage() {
  const session = await requireAdminPage();
  const cfg = embeddingConfig();

  const rows = await prisma.kbDocument.findMany({
    where: { scope: "PUBLIC" },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true,
      scope: true,
      fileName: true,
      sizeBytes: true,
      charCount: true,
      status: true,
      parseError: true,
      indexStatus: true,
      chunkCount: true,
      indexError: true,
      embeddingModel: true,
      relPath: true,
      createdAt: true,
      _count: { select: { banks: true } },
    },
  });

  const ownDocs: KbDocView[] = rows.map((d) => ({
    id: d.id,
    scope: d.scope,
    fileName: d.fileName,
    sizeBytes: d.sizeBytes,
    charCount: d.charCount,
    status: d.status,
    parseError: d.parseError,
    indexStatus: d.indexStatus,
    chunkCount: d.chunkCount,
    indexError: d.indexError,
    embeddingModel: d.embeddingModel,
    hasOriginal: !!d.relPath,
    canRetry: d.status === "FAILED" && !!d.relPath,
    linkedBanks: d._count.banks,
    grantedClassIds: [],
    createdAtLabel: TIME_FMT.format(d.createdAt),
  }));

  return (
    <AppShell role="ADMIN" userName={session.name} subtitle="公共知识库" nav={adminNav}>
      <KbManager
        role="ADMIN"
        ownDocs={ownDocs}
        publicDocs={[]}
        classes={[]}
        embeddingEnabled={cfg.enabled}
        embeddingModel={cfg.model}
      />
    </AppShell>
  );
}
