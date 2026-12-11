import Link from "next/link";
import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav } from "@/lib/nav";
import { StatStrip, SectionTitle, GradeBadge, Empty } from "@/components/ui";
import { ShieldCheck } from "@phosphor-icons/react/dist/ssr/ShieldCheck";

export default async function AdminHome() {
  const session = await requireAdminPage();

  // 计数与班级列表互不依赖，一次并发
  const [teacherCount, studentCount, classCount, batchCount, classes] = await Promise.all([
    prisma.user.count({ where: { role: "TEACHER", status: "ACTIVE" } }),
    prisma.student.count({ where: { status: "ACTIVE" } }),
    prisma.classGroup.count({ where: { status: "ACTIVE" } }),
    prisma.batch.count({ where: { status: "ACTIVE" } }),
    prisma.classGroup.findMany({
      where: { status: "ACTIVE" },
      orderBy: { createdAt: "asc" },
      include: {
        teacher: { select: { displayName: true, loginName: true } },
        _count: { select: { students: true } },
        batches: { where: { status: "ACTIVE" }, orderBy: { testDate: "desc" }, take: 1 },
      },
    }),
  ]);

  // 所有班级的最新批次成绩一次取回，避免逐班查询（N+1）
  const batchIds = classes.map((c) => c.batches[0]?.id).filter((x): x is string => !!x);
  const allResults = batchIds.length
    ? await prisma.batchResult.findMany({
        where: { batchId: { in: batchIds } },
        select: { batchId: true, grade: true, totalScore: true },
      })
    : [];

  const statsByBatch = new Map<string, { tested: number; pass: number; sum: number }>();
  for (const r of allResults) {
    if (!r.grade || r.grade === "免测" || r.totalScore == null) continue;
    const s = statsByBatch.get(r.batchId) ?? { tested: 0, pass: 0, sum: 0 };
    s.tested++;
    s.sum += r.totalScore;
    if (r.grade !== "不及格") s.pass++;
    statsByBatch.set(r.batchId, s);
  }

  const rows = classes.map((c) => {
    const batch = c.batches[0] ?? null;
    const st = batch ? statsByBatch.get(batch.id) : undefined;
    const tested = st?.tested ?? 0;
    const avg = tested ? (st?.sum ?? 0) / tested : null;
    const grade =
      tested && st
        ? st.pass / tested >= 0.9
          ? "优秀"
          : st.pass / tested >= 0.8
          ? "良好"
          : st.pass / tested >= 0.6
          ? "及格"
          : "不及格"
        : null;
    return { ...c, avg, grade, tested, batchName: batch?.name ?? null };
  });

  return (
    <AppShell
      role="ADMIN"
      userName={session.name}
      subtitle="全校教学数据 · 可进入教学工作台维护"
      nav={adminNav}
      actions={<Link href="/teacher" className="btn-primary py-1.5 text-[12px]">进入教学工作台</Link>}
    >
      <StatStrip
        className="mb-6"
        items={[
          { label: "教师", value: teacherCount, unit: "人" },
          { label: "班级", value: classCount, unit: "个" },
          { label: "学生", value: studentCount, unit: "人" },
          { label: "测试批次", value: batchCount, unit: "个" },
        ]}
      />

      <SectionTitle
        title="全部班级"
        desc="可查看全部班级；进入教学工作台后可维护成绩、名单、批次与考试数据"
        action={
          rows.length > 0 ? (
            <span className="tag border-line bg-well text-sub">
              <span className="num mr-0.5 text-[12px] text-ink">{rows.length}</span>个班级
            </span>
          ) : undefined
        }
      />

      {rows.length === 0 ? (
        <Empty title="还没有班级" desc="教师创建班级后会出现在这里。" />
      ) : (
        <div className="card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px]">
              <thead>
                <tr>
                  <th className="th">班级</th>
                  <th className="th w-[110px]">任课教师</th>
                  <th className="th w-[70px] text-right">人数</th>
                  <th className="th w-[80px] text-right">已测</th>
                  <th className="th w-[80px] text-right">均分</th>
                  <th className="th w-[90px]">综合</th>
                  <th className="th w-[150px]">最新批次</th>
                </tr>
              </thead>
              {/* 轻斑马纹：只给未悬停的偶数行上底色，避免盖住 .td 的悬停高亮 */}
              <tbody className="[&>tr:nth-child(even):not(:hover)>td]:bg-well/40">
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td className="td font-semibold text-ink">
                      <Link href={`/teacher/${c.id}`} className="hover:text-brand hover:underline">
                        {c.name}
                      </Link>
                    </td>
                    <td className="td text-body">{c.teacher.displayName}</td>
                    <td className="td tabular text-right">{c._count.students}</td>
                    <td className="td tabular text-right">
                      {c.tested > 0 ? c.tested : <span className="text-sub">0</span>}
                    </td>
                    <td className="td text-right">
                      {c.avg != null ? (
                        <span className="num text-[16px] leading-none text-ink">{c.avg.toFixed(1)}</span>
                      ) : (
                        <span className="text-sub">—</span>
                      )}
                    </td>
                    <td className="td">
                      <GradeBadge grade={c.grade} />
                    </td>
                    <td className="td text-[12px] text-sub">{c.batchName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="card relative mt-6 flex items-start gap-3 overflow-hidden px-4 py-3.5">
        <span className="absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b from-brand to-brand/20" />
        <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-btn border border-brand-line bg-brand-soft text-brand">
          <ShieldCheck size={15} weight="bold" aria-hidden="true" />
        </span>
        <div>
          <p className="text-[12.5px] font-semibold text-ink">超级管理员权限说明</p>
          <p className="mt-1 max-w-[68ch] text-[11.5px] leading-relaxed text-sub">
            管理员除教师账号与系统参数外，还可通过<b className="text-ink">教学工作台</b>跨教师、跨班级查看和维护教学数据；
            普通教师仍只能访问本人班级、题库与私有资料。
            所有改分、动名单、动批次及考试管理操作都会记入<b className="text-ink">操作审计</b>，可在「操作审计」页按时间追溯。
          </p>
        </div>
      </div>
    </AppShell>
  );
}
