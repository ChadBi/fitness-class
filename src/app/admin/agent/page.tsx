import { AppShell } from "@/components/app-shell";
import { AgentChat } from "@/components/agent/agent-chat";
import { requireAdminPage } from "@/lib/auth/guards";
import { adminNav } from "@/lib/nav";

export const dynamic = "force-dynamic";

export default async function AdminAgentPage() {
  const session = await requireAdminPage();
  return (
    <AppShell role="ADMIN" userName={session.name} subtitle="AI 管理助手（只读）" nav={adminNav}>
      <AgentChat role="ADMIN" mode="page" />
    </AppShell>
  );
}
