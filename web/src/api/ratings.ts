import { useMutation, useQuery } from "@tanstack/react-query";
import { RatingCreatedResponse, RatingLinkResponse, type RatingBody } from "@contract";
import { request } from "./client";

export function useRating(token: string) {
  const path = `/ratings/${encodeURIComponent(token)}`;
  const options = { networkMode: "always", retry: false, gcTime: 0 } as const;
  const link = useQuery({
    ...options, queryKey: ["rating-link", token], enabled: !!token, staleTime: Infinity,
    queryFn: () => request(RatingLinkResponse, path, { referrerPolicy: "no-referrer" }),
  });
  const send = useMutation({
    ...options,
    mutationFn: (body: RatingBody) => request(RatingCreatedResponse, path, {
      method: "POST", body: JSON.stringify(body), referrerPolicy: "no-referrer",
    }),
  });
  return { link, send };
}
