import { AppShell } from "@/components/app-shell";
import { AgentChat } from "@/components/agent/agent-chat";
import { requireTeacherPage } from "@/lib/auth/guards";
import { teacherNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

export default async function TeacherAgentPage() {
  const session = await requireTeacherPage();
  return (
    <AppShell role="TEACHER" userName={session.name} subtitle="AI 教研助手" nav={teacherNav()}>
      <AgentChat role="TEACHER" mode="page" />
    </AppShell>
  );
}
