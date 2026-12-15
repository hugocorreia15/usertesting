import { Link, type LinkProps } from "@tanstack/react-router";
import { segmentClass } from "@/components/ui/segmented";

/** Two pages that show the same kind of thing, as one switch under the title. */
function PageSwitch({ label, pages }: { label: string; pages: { to: LinkProps["to"]; label: string }[] }) {
  return (
    <nav aria-label={label} className="flex flex-wrap gap-1">
      {pages.map((page) => (
        <Link
          key={page.to}
          to={page.to}
          activeOptions={{ exact: true }}
          inactiveProps={{ className: segmentClass(false) }}
          activeProps={{ className: segmentClass(true) }}
        >
          {page.label}
        </Link>
      ))}
    </nav>
  );
}

export const TemplatePages = () => (
  <PageSwitch
    label="Which templates"
    pages={[
      { to: "/templates", label: "All templates" },
      { to: "/my-templates", label: "Created by me" },
    ]}
  />
);

export const SessionPages = () => (
  <PageSwitch
    label="Which sessions"
    pages={[
      { to: "/sessions", label: "All sessions" },
      { to: "/my-sessions", label: "I take part in" },
    ]}
  />
);
