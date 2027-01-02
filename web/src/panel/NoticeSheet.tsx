import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useEffectEvent, useState } from "react";
import { toast, type ToastInput } from "../toast";
import { BadgePercent, Bell, BellOff, CalendarOff, CalendarPlus, ChevronDown, Percent, ReceiptText, Star, UserRoundX } from "lucide-react";
import { panelApi } from "../api/panel";
import type { useNotifications } from "./hooks";
import {
  badgeLabel, idsToMarkOnClose, newNotices, noticeSnapshot, noticeTarget, noticeTime, noticeTitle, ratingTarget,
  type Notice, type NoticeHistory, type NoticeSnapshot,
} from "./notifications";
import type { PanelShop } from "./PanelFrame";
import { Button, Empty, Sheet, Skeleton } from "./ui";
import { useMinuteClock } from "./useMinuteClock";

const icons = {
  "appointment.booked": CalendarPlus,
  "appointment.cancelled": CalendarOff,
  "rating.low": Star,
  "appointment.client_cancelled": CalendarOff, "appointment.client_moved": Bell,
  "promotion.activated": BadgePercent, "promotion.paused": BadgePercent,
  "promotion.off": BadgePercent, "promotion.updated": BadgePercent, "promotion.deleted": BadgePercent,
  "promotions.enabled": BadgePercent, "promotions.disabled": BadgePercent,
  "no_show.report": UserRoundX, "charge.manual": Percent,
  "charge.void": ReceiptText, "barber.day_off": CalendarOff,
};

export function NoticeBell({ unread, onOpen }: { unread: number; onOpen: () => void }) {
  const label = badgeLabel(unread);
  return (
    <button type="button" aria-label={label ? `Avisos, ${unread} sin leer` : "Avisos"} onClick={onOpen}
      className="relative flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] border border-border bg-surface-raised text-text lg:size-11 lg:bg-surface lg:hover:border-muted">
      <Bell className="size-4 lg:size-5" aria-hidden="true" />
      {label && (
        <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-xs font-semibold text-on-danger tabular-nums lg:-top-1.5 lg:-right-1.5 lg:px-1.5">
          {label}
        </span>
      )}
    </button>
  );
}

type Notices = ReturnType<typeof useNotifications>;

function useOpenNotice(shop: PanelShop | undefined, notices: Notices, setOpen: (open: boolean) => void) {
  const navigate = useNavigate();
  const markRead = notices.read.mutate;
  return useCallback((notice: Notice, fromSheet = false) => {
    if (!shop) return;
    const target = noticeTarget(notice, shop);
    // Al navegar desde la hoja, el cierre ya incluye este aviso en el lote.
    if (!notice.readAt && !(fromSheet && target)) markRead({ ids: [notice.id] });
    setOpen(!target);
    if (target && notice.kind === "rating.low") {
      void ratingTarget(notice, shop, panelApi.agenda).then((destination) => navigate(destination));
    } else if (target) void navigate(target);
  }, [shop, markRead, navigate, setOpen]);
}

// PanelFrame se vuelve a montar al navegar entre secciones de la misma barbería.
let history: NoticeHistory | undefined;

export function useNoticeToasts(shop: PanelShop | undefined, ownerId: string | undefined, notices: Notices,
  listOpen: boolean, setOpen: (open: boolean) => void) {
  const open = useOpenNotice(shop, notices, setOpen);
  const key = shop ? [ownerId, shop.id, shop.barberId].join(":") : undefined;
  const { data, isFetchedAfterMount } = notices.inbox;
  useEffect(() => {
    if (history?.scope !== key) history = undefined;
    return () => toast.clearNotices();
  }, [key]);

  useEffect(() => {
    if (listOpen) toast.clearNotices();
    // Al volver a una barbería puede quedar una respuesta vieja en caché.
    if (!key || !data || (!history && !isFetchedAfterMount)) return;
    const { fresh, history: next } = newNotices(history, key, data.notifications);
    history = next;
    const newest = fresh[0];
    if (listOpen || !newest) return;

    const cards: ToastInput[] = [{
      title: noticeTitle(newest.kind), description: newest.text, icon: icons[newest.kind],
      danger: newest.kind === "charge.void", onOpen: () => open(newest),
    }];
    const remaining = fresh.length - 1;
    if (remaining > 0) {
      const title = remaining === 1 ? "Y 1 aviso más" : `Y ${remaining} avisos más`;
      cards.push({ title, icon: Bell, onOpen: () => setOpen(true) });
    }
    toast.notices(cards);
  }, [key, data, isFetchedAfterMount, listOpen, open, setOpen]);
}

export function NoticeSheet({ shop, notices, onClose }: {
  shop: PanelShop; notices: Notices; onClose: () => void;
}) {
  const { inbox, read } = notices;
  const open = useOpenNotice(shop, notices, (show) => { if (!show) onClose(); });
  const now = useMinuteClock();
  const [snapshot, setSnapshot] = useState<NoticeSnapshot>();
  const [showOlder, setShowOlder] = useState(false);
  const items = inbox.data?.notifications;
  useEffect(() => {
    if (!snapshot && items) setSnapshot(noticeSnapshot(items));
  }, [snapshot, items]);

  // La limpieza inicial de StrictMode ocurre antes de que se muestre la foto.
  const markShown = useEffectEvent(() => {
    if (!snapshot || !items) return;
    const ids = idsToMarkOnClose(snapshot, items);
    if (ids.length) read.mutate({ ids });
  });
  useEffect(() => () => markShown(), []);

  const byId = new Map(items?.map((notice) => [notice.id, notice]));
  const resolve = (ids: string[]) => ids.map((id) => byId.get(id)).filter((notice) => notice !== undefined);
  const fresh = resolve(snapshot?.fresh ?? []);
  const older = resolve(snapshot?.older ?? []);
  const unread = fresh.filter((notice) => !notice.readAt).length;
  const subtitle = unread === 1 ? "1 nuevo" : unread > 0 ? `${unread} nuevos` : undefined;

  return (
    <Sheet title="Avisos" subtitle={subtitle} onClose={onClose}>
      {(inbox.isPending || (items && !snapshot)) && <Skeleton className="h-36" />}
      {inbox.isError && !items && (
        <Empty title="No pudimos cargar los avisos." action={
          <Button variant="ghost" onClick={() => void inbox.refetch()}>Reintentar</Button>
        } />
      )}
      {snapshot && (fresh.length + older.length === 0 ? (
        <Empty icon={<BellOff />} title="No tienes avisos nuevos.">
          Cuando tu equipo registre novedades, aparecerán aquí.
        </Empty>
      ) : (
        <>
          {fresh.length > 0 ? (
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="text-muted">Más recientes arriba</span>
              {unread > 0 && (
                <Button variant="quiet" className="px-1! text-xs! font-semibold text-text!" loading={read.isPending}
                  onClick={() => read.mutate({ all: true })}>
                  Marcar todo como leído
                </Button>
              )}
            </div>
          ) : <Empty icon={<BellOff />} title="No tienes avisos nuevos." />}
          <ul className="flex flex-col gap-2.5">
            {(showOlder ? fresh.concat(older) : fresh).map((notice) => {
              const Icon = icons[notice.kind];
              const color = notice.kind === "charge.void" ? "text-danger" : notice.readAt ? "text-muted" : "text-accent";
              return (
                <li key={notice.id}>
                  {notice === older[0] && <p className="mb-2.5 text-xs text-muted">Anteriores</p>}
                  <button type="button" onClick={() => open(notice, true)} disabled={!!notice.readAt && !noticeTarget(notice, shop)}
                    className={`flex w-full items-start gap-3 rounded-[var(--radius-md)] border border-border p-3 text-left text-sm enabled:cursor-pointer enabled:hover:bg-accent-soft focus-visible:-outline-offset-2 ${notice.readAt ? "bg-surface text-muted" : "border-l-4 border-l-accent bg-surface-raised"}`}>
                    <Icon className={`mt-0.5 size-5 shrink-0 ${color}`} aria-hidden="true" />
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      <span className="mb-1 flex items-center justify-between gap-2 font-bold text-text">
                        {noticeTitle(notice.kind)}
                        {!notice.readAt && <span className="size-2 shrink-0 rounded-full bg-accent"><span className="sr-only">Sin leer</span></span>}
                      </span>
                      {notice.text}
                      <time className="mt-1 block text-xs text-muted" dateTime={notice.createdAt}>{noticeTime(notice.createdAt, now)}</time>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          {!showOlder && older.length > 0 && (
            <Button variant="ghost" className="w-full" onClick={() => setShowOlder(true)}>
              Ver anteriores <ChevronDown className="size-4" aria-hidden="true" />
            </Button>
          )}
        </>
      ))}
    </Sheet>
  );
}
