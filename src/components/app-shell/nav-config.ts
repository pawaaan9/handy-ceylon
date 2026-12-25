import type { UserRole } from "@/features/auth/roles";

export type NavIcon =
  | "dashboard"
  | "services"
  | "requests"
  | "addresses"
  | "profile"
  | "applications"
  | "jobs"
  | "technicians"
  | "customers"
  | "payments"
  | "catalogue"
  | "calendar"
  | "notifications"
  | "settings"
  | "reports"
  | "delivery"
  | "support"
  | "reviews"
  | "finance"
  | "audit";
export type NavBadge = "pendingApplications" | "openReports" | "openCases" | "reportedReviews" | "unreadNotifications";
/** `section` groups items under a heading; `badge` shows a live count next to the label. */
export type NavItem = { href: string; label: string; icon: NavIcon; section?: string; badge?: NavBadge };

export const navByRole: Record<UserRole, NavItem[]> = {
  customer: [
    { href: "/customer/dashboard", label: "Dashboard", icon: "dashboard", section: "Home services" },
    { href: "/customer/requests", label: "Requests", icon: "requests", section: "Home services" },
    { href: "/customer/bookings", label: "Bookings", icon: "jobs", section: "Home services" },
    { href: "/customer/payments", label: "Payments", icon: "payments", section: "Home services" },
    { href: "/customer/technicians", label: "Find technicians", icon: "technicians", section: "Home services" },
    { href: "/services", label: "Services", icon: "services", section: "Home services" },
    { href: "/customer/support", label: "Help and support", icon: "support", section: "Home services" },
    {
      href: "/customer/notifications",
      label: "Notifications",
      icon: "notifications",
      section: "Account",
      badge: "unreadNotifications",
    },
    { href: "/customer/addresses", label: "Addresses", icon: "addresses", section: "Account" },
    { href: "/customer/profile", label: "Profile", icon: "profile", section: "Account" },
    { href: "/customer/settings", label: "Settings", icon: "settings", section: "Account" },
  ],
  technician: [
    { href: "/technician/dashboard", label: "Dashboard", icon: "dashboard", section: "Work" },
    { href: "/technician/requests", label: "Job requests", icon: "requests", section: "Work" },
    { href: "/technician/jobs", label: "My jobs", icon: "jobs", section: "Work" },
    { href: "/technician/calendar", label: "Calendar", icon: "calendar", section: "Work" },
    { href: "/technician/earnings", label: "Earnings", icon: "payments", section: "Work" },
    { href: "/technician/reviews", label: "Reviews", icon: "reviews", section: "Work" },
    { href: "/technician/profile", label: "Profile and services", icon: "profile", section: "Account" },
    {
      href: "/technician/notifications",
      label: "Notifications",
      icon: "notifications",
      section: "Account",
      badge: "unreadNotifications",
    },
    { href: "/technician/settings", label: "Settings", icon: "settings", section: "Account" },
  ],
  // Everything an administrator needs, inside the admin panel — no links out to the public site.
  admin: [
    { href: "/admin/dashboard", label: "Dashboard", icon: "dashboard", section: "Overview" },
    {
      href: "/admin/notifications",
      label: "Notifications",
      icon: "notifications",
      section: "Overview",
      badge: "unreadNotifications",
    },
    {
      href: "/admin/technician-applications",
      label: "Applications",
      icon: "applications",
      section: "People",
      badge: "pendingApplications",
    },
    { href: "/admin/technicians", label: "Technicians", icon: "technicians", section: "People" },
    { href: "/admin/customers", label: "Customers", icon: "customers", section: "People" },
    { href: "/admin/requests", label: "Service requests", icon: "requests", section: "Operations" },
    { href: "/admin/jobs", label: "Jobs", icon: "jobs", section: "Operations" },
    { href: "/admin/payments", label: "Payments", icon: "payments", section: "Operations" },
    { href: "/admin/finance", label: "Finance", icon: "finance", section: "Operations" },
    { href: "/admin/support", label: "Support cases", icon: "support", section: "Operations", badge: "openCases" },
    { href: "/admin/reviews", label: "Reviews", icon: "reviews", section: "Operations", badge: "reportedReviews" },
    { href: "/admin/reports", label: "Message reports", icon: "reports", section: "Operations", badge: "openReports" },
    { href: "/admin/delivery", label: "Email delivery", icon: "delivery", section: "Operations" },
    { href: "/admin/catalogue", label: "Service catalogue", icon: "catalogue", section: "Platform" },
    { href: "/admin/audit", label: "Audit log", icon: "audit", section: "Platform" },
    { href: "/admin/settings", label: "Settings", icon: "settings", section: "Platform" },
  ],
};

/** Each role's notification page. */
export const notificationPaths: Record<UserRole, string> = {
  customer: "/customer/notifications",
  technician: "/technician/notifications",
  admin: "/admin/notifications",
};

export const roleLabels: Record<UserRole, string> = {
  customer: "Customer",
  technician: "Technician",
  admin: "Administrator",
};
