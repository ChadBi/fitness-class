/** 教师端共享知识库页面：私有文档上传、班级授权、向量重建与公共库浏览。 */
import { AppShell } from "@/components/app-shell";
import { KbManager, type KbDocView } from "@/components/kb/kb-manager";
import { requireTeacherPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { embeddingConfig } from "@/lib/kb/embedding";
import { teacherNav } from "@/lib/nav";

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

export default async function TeacherKbPage() {
  const session = await requireTeacherPage();
  const cfg = embeddingConfig();

  const [ownRows, publicRows, classes] = await Promise.all([
    prisma.kbDocument.findMany({
      where: { ownerId: session.uid, scope: "TEACHER_PRIVATE" },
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
        classGrants: { select: { classId: true } },
      },
    }),
    prisma.kbDocument.findMany({
      where: { scope: "PUBLIC", status: "PARSED" },
      orderBy: { createdAt: "desc" },
      take: 50,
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
      },
    }),
    prisma.classGroup.findMany({
      where: { teacherId: session.uid, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
  ]);

  const ownDocs: KbDocView[] = ownRows.map((d) => ({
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
    grantedClassIds: d.classGrants.map((g) => g.classId),
    createdAtLabel: TIME_FMT.format(d.createdAt),
  }));

  const publicDocs: KbDocView[] = publicRows.map((d) => ({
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
    canRetry: false,
    linkedBanks: 0,
    grantedClassIds: [],
    createdAtLabel: TIME_FMT.format(d.createdAt),
  }));

  return (
    <AppShell role="TEACHER" userName={session.name} subtitle="共享知识库" nav={teacherNav()}>
      <KbManager
        role="TEACHER"
        ownDocs={ownDocs}
        publicDocs={publicDocs}
        classes={classes}
        embeddingEnabled={cfg.enabled}
        embeddingModel={cfg.model}
      />
    </AppShell>
  );
}
