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
      description: "Your role, access and sign out",
      icon: UserIcon,
    },
    // Admins, and anyone granted Manage staff as an exception; a manager's
    // role does not include it (D91).
    ...(hasPermission(staff, "manage_staff")
      ? [
          {
            href: "/settings/staff",
            label: "Staff",
            description: "Invites, roles and extra access",
            icon: UsersIcon,
            prefetch: false as const,
          },
        ]
      : []),
    {
      href: "/settings/services",
      label: "Services",
      description: hasPermission(staff, "view_costs")
        ? "Prices, categories, Cult Commons"
        : "Prices and categories",
      icon: WrenchIcon,
    },
    {
      href: "/settings/build-packages",
      label: "Build packages",
      description: "Labour and parts budgets",
      icon: WrenchIcon,
    },
    {
      href: "/settings/product-categories",
      label: "Product categories",
      description: "How products are grouped",
      icon: TagIcon,
    },
    {
      href: "/settings/locations",
      label: "Locations",
      description: "Where stock is kept",
      icon: BoxIcon,
    },
    {
      href: "/settings/schedule",
      label: "Shop hours and closures",
      description: "Opening hours and capacity",
      icon: ClockIcon,
    },
    {
      href: "/settings/appointment-types",
      label: "Appointment types",
      description: "What can be booked, and online",
      icon: CalendarIcon,
    },
    ...(staff.role === "admin"
      ? [
          {
            href: "/settings/labels",
            label: "Labels and printers",
            description: "QR address, printers, label sizes",
            icon: PrinterIcon,
            prefetch: false as const,
          },
          {
            href: "/settings/payments",
            label: "Customer payments",
            description: "Stripe and part deposits",
            icon: ReceiptIcon,
            prefetch: false as const,
          },
          {
            href: "/settings/adventures",
            label: "Adventure sales",
            description: "Selling rides, and the terms",
            icon: RouteIcon,
            prefetch: false as const,
          },
        ]
      : []),
    {
      href: "/settings/install",
      label: "Install the app",
      description: "Add it to your home screen",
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
