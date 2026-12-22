import {
  HistoryIcon,
  KeyRoundIcon,
  LayoutDashboardIcon,
  SettingsIcon,
  WorkflowIcon,
  type LucideIcon,
} from "lucide-react";
import type { Route } from "next";

export type NavItem = { href: Route; label: string; icon: LucideIcon };

export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Обзор", icon: LayoutDashboardIcon },
  { href: "/workflows", label: "Процессы", icon: WorkflowIcon },
  { href: "/executions", label: "Запуски", icon: HistoryIcon },
  { href: "/credentials", label: "Подключения", icon: KeyRoundIcon },
  { href: "/settings", label: "Настройки", icon: SettingsIcon },
];

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
