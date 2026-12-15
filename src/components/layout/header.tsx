import { PanelLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useSidebar } from "@/hooks/use-sidebar";
import { Breadcrumbs } from "@/components/layout/breadcrumbs";
import { LampToggle } from "@/components/layout/lamp-toggle";

export function Header() {
  const { collapsed, toggleCollapsed } = useSidebar();

  return (
    // pl-14 clears the fixed mobile hamburger from the sidebar
    <header className="flex h-14 shrink-0 items-center gap-2 pl-14 pr-3 md:px-4">
      <Button
        tooltip={collapsed ? "Expand the sidebar" : "Collapse the sidebar"}
        variant="ghost"
        size="icon"
        onClick={toggleCollapsed}
        className="hidden shrink-0 text-muted-foreground md:inline-flex"
      >
        <PanelLeft className="size-[18px]" />
      </Button>

      <div className="min-w-0 flex-1 px-1">
        <Breadcrumbs />
      </div>

      <LampToggle />
    </header>
  );
}
