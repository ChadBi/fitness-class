import { AppShell } from "@/components/app-shell";
import { AgentChat } from "@/components/agent/agent-chat";
import { requireStudentPage } from "@/lib/auth/guards";
import { studentNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

export default async function StudentAgentPage() {
  const session = await requireStudentPage();
  return (
    <AppShell role="STUDENT" userName={session.name} subtitle="AI 智能助手" nav={studentNav}>
      <AgentChat role="STUDENT" mode="page" />
    </AppShell>
  );
}
