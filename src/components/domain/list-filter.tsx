import { LinkSegments } from "@/components/ui/link-segments";
import { withParam } from "@/lib/search-params";

/**
 * Active / Archived switch for a list page, as links that keep the search
 * text (`?q=`), so the filter is part of the URL like the query.
 */
export function ArchivedFilter({
  basePath,
  q,
  archived,
  label,
}: {
  basePath: string;
  q: string;
  archived: boolean;
  /** Accessible name, e.g. "Show customers". */
  label: string;
}) {
  const options = [
    {
      key: "active",
      text: "Active",
      href: `${basePath}${withParam("", "q", q)}`,
      current: !archived,
    },
    {
      key: "archived",
      text: "Archived",
      href: `${basePath}${withParam(new URLSearchParams({ archived: "1" }), "q", q)}`,
      current: archived,
    },
  ];
  return <LinkSegments label={label} options={options} />;
}
