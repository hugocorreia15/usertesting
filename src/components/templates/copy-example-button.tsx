import { useNavigate } from "@tanstack/react-router";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useCreateTemplate } from "@/hooks/use-templates";
import type { Template } from "@/types";
import { exampleProtocol } from "@/lib/example-protocol";

/**
 * Copies the invented example protocol into the user's own account and opens
 * the copy's Edit tab. Disabled while the copy is made, so two clicks make one.
 *
 * It awaits `mutateAsync` rather than passing callbacks to `mutate`: the copy
 * completes the first step, the refetch that follows can remove this button,
 * and callbacks given to `mutate` are dropped once their component unmounts.
 */
export function CopyExampleButton({ variant = "outline" }: { variant?: "default" | "outline" }) {
  const create = useCreateTemplate();
  const navigate = useNavigate();

  const copy = async () => {
    let template: Template;
    try {
      template = await create.mutateAsync(exampleProtocol());
    } catch {
      toast.error("The example could not be copied. Check the connection and try again.");
      return;
    }
    toast.success("Example copied. It is yours to change.");
    void navigate({ to: "/templates/$templateId", params: { templateId: template.id }, search: { tab: "edit" } });
  };

  return (
    <Button type="button" variant={variant} disabled={create.isPending} onClick={copy}>
      Copy the example
    </Button>
  );
}
