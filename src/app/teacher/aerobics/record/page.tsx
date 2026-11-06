import Link from "next/link";
import { AppShell } from "@/components/app-shell";
import { RoutineRecorder } from "@/components/aerobics/routine-recorder";
import { requireTeacherPage } from "@/lib/auth/guards";
import { teacherNav } from "@/lib/nav";

/**
 * 录制标准动作。
 *
 * 鉴权在 `app/teacher/layout.tsx` 已经做过一次，这里再调一次是纵深防御，
 * 也与项目其它页面的写法保持一致。
 */
export default async function RecordRoutinePage() {
  const session = await requireTeacherPage();

  return (
    <AppShell
      role="TEACHER"
      userName={session.name}
      subtitle="录制标准动作"
      nav={teacherNav()}
    >
      <div className="mb-4 flex items-center gap-2 text-[12px] text-sub">
        <Link href="/teacher/aerobics" className="hover:text-ink">
          健美操训练
        </Link>
        <span className="text-line-strong">/</span>
        <span className="font-semibold text-ink">录制标准动作</span>
      </div>

      <RoutineRecorder />
    </AppShell>
  );
}
