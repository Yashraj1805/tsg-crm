"use client";

import Link from "next/link";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Bell } from "lucide-react";
import { markNotificationsRead } from "@/lib/actions/lead-actions";
import type { Notification } from "@/lib/types/crm";
import { relativeTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function NotificationBell({ notifications }: { notifications: Notification[] }) {
  const router = useRouter();
  const [, start] = useTransition();
  const unread = notifications.filter((n) => !n.read_at).length;

  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open && unread > 0) {
          start(async () => {
            await markNotificationsRead();
            router.refresh();
          });
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="relative" aria-label={`Notifications (${unread} unread)`}>
          <Bell className="h-5 w-5" />
          {unread > 0 && (
            <span className="absolute right-1 top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold text-white">
              {unread > 9 ? "9+" : unread}
            </span>
          )}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel>Notifications</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {notifications.length === 0 && <div className="px-2 py-6 text-center text-sm text-slate-500">No notifications yet</div>}
        {notifications.map((n) => (
          <DropdownMenuItem key={n.id} asChild>
            <Link href={n.link ?? "/crm"} className="flex flex-col items-start gap-0.5">
              <span className={n.read_at ? "text-slate-600" : "font-medium"}>{n.title}</span>
              {n.body && <span className="text-xs text-slate-500">{n.body}</span>}
              <span className="text-[11px] text-slate-400">{relativeTime(n.created_at)}</span>
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
