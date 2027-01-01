// Registro de acciones (SEC-07, db/17-audit-log.sql). Se consulta con `npm.cmd run auditoria:ver`.

import { pool } from "./db";

export function auditClientChange(shopId: string, id: string, phone: string, change: "cancel" | "move") {
  const masked = phone.slice(0, 3) + "•••" + phone.slice(-4);
  return audit({ shopId, action: `appointment.client_${change}`, target: `${id} ${masked}` });
}

export interface AuditEntry {
  action: string;
  ownerId?: string | null;
  shopId?: string | null;
  /** Sobre qué: id de cita, barbero, servicio… Nunca datos personales ni secretos. */
  target?: string | null;
  ip?: string | null;
}

/** Nunca lanza: si el registro falla, la acción que ya se hizo sigue siendo válida. */
export async function audit({ action, ownerId, shopId, target, ip }: AuditEntry): Promise<void> {
  try {
    await pool.query(`INSERT INTO audit_log (action, owner_id, shop_id, target, ip) VALUES ($1, $2, $3, $4, $5)`, [
      action,
      ownerId ?? null,
      shopId ?? null,
      target?.slice(0, 120) ?? null,
      ip?.slice(0, 64) ?? null,
    ]);
  } catch (err) {
    console.error(`[auditoría] no se pudo registrar "${action}": ${(err as Error).message}`);
  }
}
