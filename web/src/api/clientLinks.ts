import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ClientCancelResponse, ClientLinkResponse, ClientMoveResponse, PublicShop } from "@contract";
import { ApiError, request } from "./client";

const path = (token: string) => `/client-links/${encodeURIComponent(token)}`;
const key = (token: string) => ["client-link", token];

export function useClientLink(token: string) {
  return useQuery({
    queryKey: key(token),
    enabled: !!token,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    queryFn: async () => {
      const link = await request(ClientLinkResponse, path(token));
      const profile = await request(PublicShop, `/shop?${new URLSearchParams({ shop: link.shop.slug })}`);
      return { ...link, shop: { ...profile, ...link.shop } };
    },
  });
}

type Change = { id: string; start?: string };

export function useChangeAppointment(token: string) {
  const qc = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: async ({ id, start }: Change) => {
      const base = `${path(token)}/appointments/${encodeURIComponent(id)}`;
      return start
        ? request(ClientMoveResponse, base + "/move", { method: "POST", body: JSON.stringify({ start }) })
        : request(ClientCancelResponse, base + "/cancel", { method: "POST" });
    },
    onSettled: (_, error) => {
      if (!error || error instanceof ApiError && error.code === "CONFLICT") {
        void qc.invalidateQueries({ queryKey: ["slots"] });
      }
      if (!error || error instanceof ApiError && (error.code === "CHANGE_CUTOFF" || error.status === 404)) {
        return qc.invalidateQueries({ queryKey: key(token) });
      }
    },
  });
}
