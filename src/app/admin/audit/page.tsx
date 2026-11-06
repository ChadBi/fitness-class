import { prisma } from "@/lib/db";
import { requireAdminPage } from "@/lib/auth/guards";
import { AppShell } from "@/components/app-shell";
import { adminNav } from "@/lib/nav";
import { SectionTitle, Empty } from "@/components/ui";
import { ACTION_LABEL } from "@/lib/audit";

/** 操作审计（P0-5）：谁在什么时候改了什么 */

const ROLE_LABEL: Record<string, string> = {
  ADMIN: "管理员",
  TEACHER: "教师",
  STUDENT: "学生",
};

export default async function AuditPage() {
  const session = await requireAdminPage();

  const logs = await prisma.auditLog.findMany({
    orderBy: { createdAt: "desc" },
    take: 200,
  });

  const counts = await prisma.auditLog.groupBy({
    by: ["action"],
    _count: { _all: true },
  });

  return (
    <AppShell
      role="ADMIN"
      userName={session.name}
      subtitle={`最近 ${logs.length} 条操作记录`}
      nav={adminNav}
    >
      <SectionTitle
        title="操作审计"
        desc="记录改分、动名单、动批次的操作。只保留有追溯价值的动作，不做全量埋点。"
      />

      {logs.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-1.5">
          {counts.map((c) => (
            <span
              key={c.action}
              className="inline-flex items-center gap-1.5 rounded-btn border border-line bg-card py-1 pl-2.5 pr-1 text-[11.5px] font-semibold text-body shadow-card"
            >
              {ACTION_LABEL[c.action] ?? c.action}
              <span className="num min-w-[22px] rounded-[6px] bg-well px-1.5 text-center text-[13px] leading-[18px] text-ink">
                {c._count._all}
              </span>
            </span>
          ))}
        </div>
      )}

      {logs.length === 0 ? (
        <Empty
          title="还没有操作记录"
          desc="教师保存成绩、增删学生或批次后，这里会按时间倒序显示。"
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="max-h-[640px] overflow-auto">
            <table className="w-full min-w-[640px]">
              {/* 表头吸顶时底部补一条发丝线，滚动时与内容分开 */}
              <thead className="sticky top-0 z-[1] shadow-[0_1px_0_rgb(var(--c-line))]">
                <tr>
                  <th className="th w-[150px]">时间</th>
                  <th className="th w-[130px]">操作人</th>
                  <th className="th w-[110px]">动作</th>
                  <th className="th">摘要</th>
                </tr>
              </thead>
              {/* 轻斑马纹：只给未悬停的偶数行上底色，避免盖住 .td 的悬停高亮 */}
              <tbody className="[&>tr:nth-child(even):not(:hover)>td]:bg-well/40">
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td className="td tabular whitespace-nowrap text-[12px] text-sub">
                      {l.createdAt.toLocaleString("zh-CN", {
                        month: "2-digit",
                        day: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                        second: "2-digit",
                      })}
                    </td>
                    <td className="td">
                      <span className="font-semibold text-ink">{l.actorName}</span>
                      <span className="ml-1.5 text-[11px] text-sub">
                        {ROLE_LABEL[l.actorRole] ?? l.actorRole}
                      </span>
                    </td>
                    <td className="td">
                      <span className="tag border-line bg-well font-semibold text-body">
                        {ACTION_LABEL[l.action] ?? l.action}
                      </span>
                    </td>
                    <td className="td text-body">{l.summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
