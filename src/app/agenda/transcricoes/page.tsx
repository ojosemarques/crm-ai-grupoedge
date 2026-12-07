import { PageHeader } from "@/components/layout/page-header";
import { requirePageAuthentication } from "@/modules/auth/http/authentication-guards";
import { getFathomService } from "@/modules/fathom/application/fathom-service";
import { UnmatchedTranscriptsWorkspace } from "@/modules/fathom/ui/unmatched-transcripts-workspace";

export const dynamic = "force-dynamic";

export default async function FathomTranscriptsPage() {
  const context = await requirePageAuthentication();
  const initial = await getFathomService().listUnmatched(context);
  return (
    <main className="page-canvas">
      <PageHeader
        eyebrow="Agenda"
        title="Calls sem lead"
        description="Gravações do Fathom que o CRM não conseguiu vincular automaticamente a um lead. Vincule ou descarte."
      />
      <UnmatchedTranscriptsWorkspace initial={initial} />
    </main>
  );
}
