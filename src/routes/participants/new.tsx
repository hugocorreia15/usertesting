import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { PageWrapper } from "@/components/layout/page-wrapper";
import {
  ParticipantForm,
  type ParticipantFormData,
} from "@/components/participants/participant-form";
import { useCreateParticipant } from "@/hooks/use-participants";
import { toast } from "sonner";

export const Route = createFileRoute("/participants/new")({
  component: NewParticipantPage,
  // next: "session" comes from New session, which gets the new participant back.
  validateSearch: (search: Record<string, unknown>): { next?: "session"; templateId?: string } => ({
    next: search.next === "session" ? "session" : undefined,
    templateId: (search.templateId as string) || undefined,
  }),
});

function NewParticipantPage() {
  const navigate = useNavigate();
  const create = useCreateParticipant();
  const { next, templateId } = Route.useSearch();

  const handleSubmit = async (data: ParticipantFormData) => {
    try {
      const p = await create.mutateAsync({
        name: data.name,
        email: data.email || null,
        age: data.age ? parseInt(data.age) : null,
        gender: data.gender || null,
        occupation: data.occupation || null,
        tech_proficiency:
          (data.tech_proficiency as "low" | "medium" | "high") || null,
        notes: data.notes || null,
      });
      toast.success("Participant created");
      if (next === "session") {
        navigate({ to: "/sessions/new", search: { templateId, participantId: p.id } });
      } else {
        navigate({
          to: "/participants/$participantId",
          params: { participantId: p.id },
        });
      }
    } catch {
      toast.error("Failed to create participant");
    }
  };

  return (
    <PageWrapper help="participants-mgmt" title="New Participant">
      <ParticipantForm onSubmit={handleSubmit} submitLabel="Create Participant" />
    </PageWrapper>
  );
}
