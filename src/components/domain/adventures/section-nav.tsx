import { GroupChips } from "@/components/ui/link-segments";

const SECTIONS = [
  { href: "/adventures", label: "Routes" },
  { href: "/adventures/bookings", label: "Bookings" },
  { href: "/adventures/reviews", label: "Reviews" },
  { href: "/adventures/packs", label: "Packs" },
  { href: "/adventures/departures", label: "Departures" },
  { href: "/adventures/handovers", label: "Handovers" },
  { href: "/adventures/live", label: "Live" },
  { href: "/adventures/trackers", label: "Trackers" },
] as const;

export type AdventureSection = (typeof SECTIONS)[number]["href"];

/**
 * Links between the Adventures lists (D182). Not fetched ahead: no page of
 * Adventures has a loading.tsx to show.
 */
export function AdventuresSectionNav({ current }: { current: AdventureSection }) {
  return (
    <GroupChips
      label="Adventures sections"
      pages
      options={SECTIONS.map((s) => ({
        key: s.href,
        text: s.label,
        href: s.href,
        current: s.href === current,
        prefetch: false as const,
      }))}
    />
  );
}
