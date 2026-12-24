import type { ComponentType, SVGProps } from "react";

import type { StaffRole } from "@/lib/auth/permissions";

import {
  BagIcon,
  BikeIcon,
  BoxIcon,
  CalendarIcon,
  ChartIcon,
  HomeIcon,
  MoreIcon,
  PrinterIcon,
  ReceiptIcon,
  RouteIcon,
  ScanIcon,
  SettingsIcon,
  TagIcon,
  TruckIcon,
  UserIcon,
  UsersIcon,
  WrenchIcon,
} from "@/components/ui/icons";

export type NavItem = {
  href: string;
  label: string;
  icon: ComponentType<SVGProps<SVGSVGElement>>;
  /** For the More list: at most about 34 characters, one line on a phone. */
  description?: string;
  /** Other sections this item is active for (Inventory: products and units). */
  also?: readonly string[];
  /**
   * Only admins can open it (its pages call requireAdmin()), so it is not
   * listed for anyone else (as /settings hides Labels and Staff).
   */
  adminOnly?: boolean;
  /**
   * Only these roles can open it (its pages call requireRole()), so it is
   * listed for them only.
   */
  roles?: readonly StaffRole[];
  /**
   * `false` for a page without a loading.tsx (DESIGN.md "Loading"): what is
   * fetched ahead for it is never shown. A unit test holds these against
   * the files (nav-prefetch.test.tsx).
   */
  prefetch?: false;
};

/** Bottom tab bar on phones; Scan sits in the middle, raised. */
export const TABS: readonly NavItem[] = [
  { href: "/", label: "Today", icon: HomeIcon, prefetch: false },
  { href: "/jobs", label: "Jobs", icon: WrenchIcon },
  { href: "/scan", label: "Scan", icon: ScanIcon },
  { href: "/inventory", label: "Inventory", icon: BoxIcon, also: ["/products", "/units"] },
  { href: "/more", label: "More", icon: MoreIcon },
];

/**
 * Everything else, listed on /more and in the iPad rail: what the counter
 * opens all day, then reports and pay, then the rest.
 */
export const MORE_ITEMS: readonly NavItem[] = [
  {
    href: "/customers",
    label: "Customers",
    icon: UsersIcon,
    description: "People and contact details",
  },
  { href: "/bikes", label: "Bikes", icon: BikeIcon, description: "Bikes and service history" },
  {
    href: "/appointments",
    label: "Appointments",
    icon: CalendarIcon,
    description: "Bookings, shop hours and capacity",
  },
  {
    href: "/sales",
    label: "Sales",
    icon: ReceiptIcon,
    description: "Sales, refunds and restocks",
  },
  {
    href: "/consignment",
    label: "Consignment",
    icon: TagIcon,
    description: "Consignors, items and settlements",
  },
  {
    href: "/purchasing",
    label: "Purchasing",
    icon: TruckIcon,
    description: "Suppliers, orders and receiving",
  },
  {
    href: "/reports",
    label: "Reports",
    icon: ChartIcon,
    description: "Daily and period reports",
    prefetch: false,
  },
  {
    href: "/payouts",
    label: "Payouts",
    icon: ReceiptIcon,
    description: "What you owe and what is paid",
    adminOnly: true,
    prefetch: false,
  },
  {
    // D277: every staff member's own service pay (empty state without a rule).
    href: "/my-pay",
    label: "My pay",
    icon: UserIcon,
    description: "Your service pay and payments",
    prefetch: false,
  },
  { href: "/labels", label: "Labels", icon: PrinterIcon, description: "QR labels and print jobs" },
  {
    href: "/shopify",
    label: "Shopify",
    icon: BagIcon,
    description: "Online sync, orders and errors",
    adminOnly: true,
    prefetch: false,
  },
  {
    href: "/adventures",
    label: "Adventures",
    icon: RouteIcon,
    description: "Routes, bookings, reviews and packs",
    prefetch: false,
  },
  {
    // D127: what visitors suggest for the shop directory on bicii.sg/shops.
    href: "/shop-suggestions",
    label: "Shop suggestions",
    icon: BagIcon,
    description: "Sent in from bicii.sg/shops",
    roles: ["admin", "manager"],
  },
  {
    href: "/settings",
    label: "Settings",
    icon: SettingsIcon,
    description: "Profile, staff and app",
    prefetch: false,
  },
];

/**
 * The More destinations this staff member can open (admin-only ones for
 * admins, role-limited ones for those roles); null before the session is read.
 */
export function moreItemsFor(role: StaffRole | null): readonly NavItem[] {
  return MORE_ITEMS.filter(
    (item) =>
      (!item.adminOnly || role === "admin") &&
      (!item.roles || (role !== null && item.roles.includes(role))),
  );
}

/** True when `pathname` is `href` or below it ("/" only matches itself). */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** True when `pathname` is in the item's section or one of its `also` sections. */
export function isItemActive(pathname: string, item: Pick<NavItem, "href" | "also">): boolean {
  return (
    isActive(pathname, item.href) || (item.also ?? []).some((href) => isActive(pathname, href))
  );
}

/** The More tab is active for every destination it lists. */
export function isMoreActive(pathname: string): boolean {
  return isActive(pathname, "/more") || MORE_ITEMS.some((item) => isItemActive(pathname, item));
}
