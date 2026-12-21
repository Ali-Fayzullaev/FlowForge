import { LayoutDashboardIcon, SettingsIcon, type LucideIcon } from "lucide-react";
import type { Route } from "next";

export type NavItem = { href: Route; label: string; icon: LucideIcon };

/**
 * Разделы навигации. Раздел появляется здесь только вместе с работающей страницей:
 * процессы, журнал и подключения добавляются на следующих этапах.
 */
export const NAV_ITEMS: NavItem[] = [
  { href: "/dashboard", label: "Обзор", icon: LayoutDashboardIcon },
  { href: "/settings", label: "Настройки", icon: SettingsIcon },
];

export function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}
