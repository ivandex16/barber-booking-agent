import type { OwnerResponse, Permission } from "../../../src/api/contract";

type Access = Pick<OwnerResponse["shops"][number], "role" | "permissions">;

export function can(shop: Access, key: Permission) {
  return shop.role === "owner" || shop.permissions.includes(key);
}
