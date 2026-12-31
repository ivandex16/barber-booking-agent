import { useNavigate } from "@tanstack/react-router";
import { BadgePercent, Bell, CalendarOff, Percent, ReceiptText, UserRoundX } from "lucide-react";
import type { useNotifications } from "./hooks";
import { badgeLabel, noticeTarget, noticeTime, type Notice } from "./notifications";
import type { PanelShop } from "./PanelFrame";
import { Button, Empty, Sheet, Skeleton } from "./ui";
import { useMinuteClock } from "./useMinuteClock";

const icons = {
  "promotion.activated": BadgePercent, "promotion.paused": BadgePercent,
  "promotion.off": BadgePercent, "promotion.updated": BadgePercent,
  "promotions.enabled": BadgePercent, "promotions.disabled": BadgePercent,
  "no_show.report": UserRoundX, "charge.manual": Percent,
  "charge.void": ReceiptText, "barber.day_off": CalendarOff,
};

export function NoticeBell({ unread, onOpen }: { unread: number; onOpen: () => void }) {
  const label = badgeLabel(unread);
  return (
    <button type="button" aria-label={label ? `Avisos, ${unread} sin leer` : "Avisos"} onClick={onOpen}
      className="relative flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] hover:bg-surface-raised">
      <Bell className="size-5" aria-hidden="true" />
      {label && (
        <span className="absolute top-0 right-0 flex h-5 min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs font-bold text-on-accent">
          {label}
        </span>
      )}
    </button>
  );
}

export function NoticeSheet({ shop, notices, onClose }: {
  shop: PanelShop; notices: ReturnType<typeof useNotifications>; onClose: () => void;
}) {
  const { inbox, read } = notices;
  const navigate = useNavigate();
  const now = useMinuteClock();
  const open = (notice: Notice) => {
    if (!notice.readAt) read.mutate({ ids: [notice.id] });
    const target = noticeTarget(notice, shop);
    if (target) {
      onClose();
      void navigate(target);
    }
  };

  return (
    <Sheet title="Avisos" onClose={onClose}>
      {inbox.isPending && <Skeleton className="h-36" />}
      {inbox.isError && (
        <Empty title="No pudimos cargar los avisos." action={
          <Button variant="ghost" onClick={() => void inbox.refetch()}>Reintentar</Button>
        } />
      )}
      {inbox.isSuccess && (inbox.data.notifications.length === 0 ? <Empty title="No tienes avisos nuevos." /> : (
        <>
          {inbox.data.unread > 0 && (
            <Button variant="ghost" loading={read.isPending} onClick={() => read.mutate({ all: true })}>
              Marcar todo como leído
            </Button>
          )}
          <ul className="divide-y divide-border overflow-clip rounded-[var(--radius-md)] border border-border">
            {inbox.data.notifications.map((notice) => {
              const Icon = icons[notice.kind];
              return (
                <li key={notice.id}>
                  <button type="button" onClick={() => open(notice)} disabled={!!notice.readAt && !noticeTarget(notice, shop)}
                    className={`flex w-full items-start gap-3 p-3 text-left text-sm enabled:cursor-pointer enabled:hover:bg-accent-soft focus-visible:-outline-offset-2 ${notice.readAt ? "" : "bg-surface-raised font-semibold"}`}>
                    <Icon className={`mt-0.5 size-5 shrink-0 ${notice.readAt ? "text-muted" : "text-accent"}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      {notice.text}
                      <time className="mt-1 block text-xs font-normal text-muted" dateTime={notice.createdAt}>{noticeTime(notice.createdAt, now)}</time>
                    </span>
                    {!notice.readAt && <span className="mt-1.5 size-2 shrink-0 rounded-full bg-accent"><span className="sr-only">Sin leer</span></span>}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ))}
    </Sheet>
  );
}
