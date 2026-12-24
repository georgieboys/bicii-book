import type { Metadata } from "next";

import { moreItemsFor } from "@/components/shell/nav";
import { PageHeader } from "@/components/ui/page-header";
import { MenuRow, RowList } from "@/components/ui/row-list";
import { requireStaff } from "@/lib/auth/session";

export const metadata: Metadata = { title: "More" };

export default async function MorePage() {
  const staff = await requireStaff();
  return (
    <>
      <PageHeader title="More" />
      <nav aria-label="More sections">
        <RowList>
          {moreItemsFor(staff.role).map((item) => (
            <MenuRow
              key={item.href}
              href={item.href}
              icon={item.icon}
              label={item.label}
              description={item.description}
              prefetch={item.prefetch}
            />
          ))}
        </RowList>
      </nav>
    </>
  );
}
