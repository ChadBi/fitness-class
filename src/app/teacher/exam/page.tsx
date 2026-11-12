/**
 * 教师端「考试与题库」首页（P0 骨架）。
 *
 * 本期只打通第 1 步：上传资料 → 解析成文本 → 落到自己名下。
 * AI 出题、组卷、考试、报告在 P1–P3 接入，入口先留好。
 */
import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { Empty, SectionTitle, StatStrip } from "@/components/ui";
import { MaterialList, type MaterialItem } from "@/components/exam/material-list";
import { MaterialUploader } from "@/components/exam/material-uploader";
import { requireTeacherPage } from "@/lib/auth/guards";
import { prisma } from "@/lib/db";
import { teacherNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

/** 固定时区，避免服务端与浏览器渲染不一致 */
const TIME_FMT = new Intl.DateTimeFormat("zh-CN", {
  timeZone: "Asia/Shanghai",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

export default async function TeacherExamPage() {
  const session = await requireTeacherPage();

  // 资源边界只看 teacherId：资料与班级都必须是这位教师自己的
  const [materials, classes, bankCount, publishedCount] = await Promise.all([
    prisma.examMaterial.findMany({
      where: { teacherId: session.uid },
      orderBy: { createdAt: "desc" },
      take: 50,
      select: {
        id: true,
        fileName: true,
        sizeBytes: true,
        charCount: true,
        status: true,
        parseError: true,
        createdAt: true,
      },
    }),
    prisma.classGroup.findMany({
      where: { teacherId: session.uid, status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    }),
    prisma.questionBank.count({ where: { teacherId: session.uid } }),
    prisma.question.count({ where: { bank: { teacherId: session.uid }, status: "PUBLISHED" } }),
  ]);

  const items: MaterialItem[] = materials.map((m) => ({
    id: m.id,
    fileName: m.fileName,
    sizeBytes: m.sizeBytes,
    charCount: m.charCount,
    status: m.status,
    parseError: m.parseError,
    createdAtLabel: TIME_FMT.format(m.createdAt),
  }));
  const parsedCount = materials.filter((m) => m.status === "PARSED").length;
  const totalChars = materials.reduce((sum, m) => sum + m.charCount, 0);

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle="考试与题库 · 资料准备"
      nav={teacherNav()}
    >
      <div className="max-w-4xl space-y-5">
        <StatStrip
          items={[
            { label: "资料", value: materials.length, unit: "份" },
            { label: "已解析", value: parsedCount, unit: "份" },
            { label: "可用文字", value: totalChars.toLocaleString(), unit: "字" },
            { label: "题库 / 已审核题", value: `${bankCount} / ${publishedCount}`, unit: "个" },
          ]}
        />

        <div>
          <SectionTitle
            title="上传资料"
            desc="资料只属于你自己，可以发布到你带的任意班级；其他教师看不到。"
            action={
              <div className="flex shrink-0 gap-2">
                <Link href="/teacher/exam/banks" className="btn btn-ghost">
                  题库与 AI 出题
                </Link>
                <Link href="/teacher/exam/exams" className="btn btn-primary">
                  考试与结果
                </Link>
              </div>
            }
          />
          <MaterialUploader classes={classes} />
        </div>

        <div>
          <SectionTitle
            title="我的资料"
            desc="解析成功后再由 AI 生成题目。扫描件、加密文档会标记为解析失败。"
          />
          {items.length === 0 ? (
            <Empty title="还没有上传资料" desc="先上传一份课件或讲义，后续出题都基于这里的内容。" />
          ) : (
            <MaterialList items={items} />
          )}
        </div>

        <p className="text-[11px] leading-relaxed text-sub">
          资料上传、AI 出题、组卷发布、学生考试与成绩报告已接通；练习模式与错题本为后续可选增强。
        </p>
      </div>
    </AppShell>
  );
}
