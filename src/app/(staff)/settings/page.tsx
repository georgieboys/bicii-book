import type { Metadata } from "next";

import {
  BoxIcon,
  CalendarIcon,
  ClockIcon,
  PrinterIcon,
  ReceiptIcon,
  RouteIcon,
  ShareIcon,
  TagIcon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
} from "@/components/ui/icons";
import { PageHeader } from "@/components/ui/page-header";
import { MenuRow, RowList } from "@/components/ui/row-list";
import { hasPermission } from "@/lib/auth/permissions";
import { requireStaff } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const staff = await requireStaff();
  // prefetch: false where the page has no loading.tsx (DESIGN.md "Loading").
  const items = [
    {
      href: "/settings/profile",
      label: "Your profile",
      description: "Your role, what you can do, and sign out",
      icon: UserIcon,
    },
    // Admins, and anyone granted Manage staff as an exception; a manager's
    // role does not include it (D91).
    ...(hasPermission(staff, "manage_staff")
      ? [
          {
            href: "/settings/staff",
            label: "Staff",
            description: "Invite staff, roles, extra access and deactivation",
            icon: UsersIcon,
            prefetch: false as const,
          },
        ]
      : []),
    {
      href: "/settings/services",
      label: "Services",
      description: hasPermission(staff, "view_costs")
        ? "Services, prices, categories and the Cult Commons rate"
        : "Services, prices and categories",
      icon: WrenchIcon,
    },
    {
      href: "/settings/build-packages",
      label: "Build packages",
      description: "Full builds and build-only packages, with their labour and parts budget",
      icon: WrenchIcon,
    },
    {
      href: "/settings/product-categories",
      label: "Product categories",
      description: "How inventory products are grouped",
      icon: TagIcon,
    },
    {
      href: "/settings/locations",
      label: "Locations",
      description: "Where stock is kept, and the default location",
      icon: BoxIcon,
    },
    {
      href: "/settings/schedule",
      label: "Shop hours and closures",
      description: "Opening hours, closures and intake capacity",
      icon: ClockIcon,
    },
    {
      href: "/settings/appointment-types",
      label: "Appointment types",
      description: "What can be booked, how long it takes, and online booking",
      icon: CalendarIcon,
    },
    ...(staff.role === "admin"
      ? [
          {
            href: "/settings/labels",
            label: "Labels and printers",
            description: "QR address, printers and label sizes",
            icon: PrinterIcon,
            prefetch: false as const,
          },
          {
            href: "/settings/payments",
            label: "Customer payments",
            description: "Stripe and the deposit on indent parts",
            icon: ReceiptIcon,
            prefetch: false as const,
          },
          {
            href: "/settings/adventures",
            label: "Adventure sales",
            description: "Whether riders can buy certified rides, and the terms",
            icon: RouteIcon,
            prefetch: false as const,
          },
        ]
      : []),
    {
      href: "/settings/install",
      label: "Install the app",
      description: "Add BICII Admin to your home screen",
      icon: ShareIcon,
    },
  ];
  return (
    <>
      <PageHeader title="Settings" />
      <RowList>
        {items.map((item) => (
          <MenuRow key={item.href} {...item} />
        ))}
      </RowList>
    </>
  );
}
