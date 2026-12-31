// Las cuentas y membresías son globales (db/06-auth.sql): app_user no puede leerlas.
// Las invitaciones del panel pasan por withShop. Solo el canje público busca por hash.
import { pool, rollbackFailed, withShop, type Db } from "./db";
import type { AcceptInvitationBody, NewInvitationBody, PendingInvitation, TeamMember, TeamResponse, UpdateMemberBody } from "./contract";
import type { OwnerView } from "./auth.service";
import { hashPassword, hashToken, newToken } from "./passwords";
import { ALL_PERMISSIONS, ROLES, type Role } from "./permissions";

export class TeamError extends Error {
  constructor(readonly status: number, readonly code: string, message: string) {
    super(message);
  }
}

const invalid = () => new TeamError(404, "INVITATION_INVALID", "Este enlace ya no sirve. Pídele uno nuevo al dueño.");
const alreadyMember = () => new TeamError(409, "ALREADY_MEMBER", "Esa persona ya pertenece a la barbería.");
const pending = "used_at IS NULL AND revoked_at IS NULL AND expires_at > clock_timestamp()";
const fields = 'id, name, email, role, barber_id AS "barberId", permissions, discount_cap_pct AS "discountCapPct", expires_at AS "expiresAt"';
type InvitationRow = Omit<PendingInvitation, "expiresAt"> & { expiresAt: Date };
const invitationView = (row: InvitationRow): PendingInvitation => ({ ...row, expiresAt: row.expiresAt.toISOString() });

export async function team(shopId: string): Promise<TeamResponse> {
  const { rows } = await pool.query<TeamMember>(
    `SELECT o.id, o.name, o.email, m.role, m.barber_id AS "barberId", m.permissions, m.discount_cap_pct AS "discountCapPct",
            f.confirmed_at IS NOT NULL AS "mfaEnabled"
       FROM shop_members m JOIN owners o ON o.id = m.owner_id LEFT JOIN owner_mfa f ON f.owner_id = o.id
      WHERE m.shop_id = $1 ORDER BY m.role, o.name`, [shopId],
  );
  const ids = rows.flatMap((m) => m.barberId ? [m.barberId] : []);
  const barbers = new Map(ids.length ? (await withShop(shopId, (db) => db.query<{ id: string; name: string }>(
    "SELECT id, name FROM barbers WHERE shop_id=$1 AND id=ANY($2::text[])", [shopId, ids],
  ))).rows.map((b) => [b.id, b.name]) : []);
  const invitations = await withShop(shopId, (db) => db.query<InvitationRow>(
    `SELECT ${fields} FROM member_invitations WHERE shop_id = $1 AND ${pending} ORDER BY created_at`, [shopId],
  ));
  return {
    members: rows.map((m) => ({
      ...m, permissions: m.role === "owner" ? ALL_PERMISSIONS : m.permissions,
      ...(m.barberId && { barberName: barbers.get(m.barberId) }),
    })),
    invitations: invitations.rows.map(invitationView),
  };
}

export async function invite(shopId: string, ownerId: string, body: NewInvitationBody, webUrl: string) {
  const { name, email, role, barberId, permissions = [], discountCapPct } = body;
  // La membresía se consulta con api_user y los enlaces con app_user. Si alguien canjea
  // el enlace entre ambas consultas, no debe quedar otro enlace válido para ese miembro.
  const accepted = (db: Db) => db.query<{ n: number }>(
    "SELECT count(*)::int AS n FROM member_invitations WHERE shop_id = $1 AND (email = $2 OR barber_id = $3) AND used_at IS NOT NULL",
    [shopId, email, barberId],
  ).then(({ rows }) => rows[0]!.n);
  const before = await withShop(shopId, accepted);
  const member = await pool.query(
    `SELECT 1 FROM shop_members m JOIN owners o ON o.id = m.owner_id WHERE m.shop_id = $1 AND o.email = $2`,
    [shopId, email],
  );
  if (member.rowCount) throw alreadyMember();
  const unavailable = () => new TeamError(409, "BARBER_UNAVAILABLE", "La ficha no existe aquí, está desactivada o ya tiene una cuenta o invitación pendiente.");
  if (barberId && (await pool.query("SELECT 1 FROM shop_members WHERE shop_id=$1 AND barber_id=$2", [shopId, barberId])).rowCount) {
    throw unavailable();
  }
  return withShop(shopId, async (db) => {
    // Serializa los reemplazos y el límite de 20 incluso con dos pedidos simultáneos.
    // NO KEY UPDATE permite que el canje compruebe la FK de shop_members mientras esperamos el enlace.
    await db.query("SELECT id FROM shops WHERE id = $1 FOR NO KEY UPDATE", [shopId]);
    if (barberId) {
      const free = await db.query(
        `SELECT 1 FROM barbers WHERE shop_id=$1 AND id=$2 AND active AND NOT EXISTS (
          SELECT 1 FROM member_invitations WHERE shop_id=$1 AND barber_id=$2 AND ${pending}
        ) FOR KEY SHARE`, [shopId, barberId],
      );
      if (!free.rowCount) throw unavailable();
    }
    const revoked = await db.query<{ id: string }>(
      `UPDATE member_invitations SET revoked_at = now() WHERE shop_id = $1 AND email = $2 AND ${pending} RETURNING id`,
      [shopId, email],
    );
    // El UPDATE anterior espera si hay un canje en curso y bloquea los enlaces aún vigentes.
    if (await accepted(db) !== before) throw barberId ? unavailable() : alreadyMember();
    const count = await db.query(`SELECT 1 FROM member_invitations WHERE shop_id = $1 AND ${pending} OFFSET 19 LIMIT 1`, [shopId]);
    if (count.rowCount) throw new TeamError(409, "INVITATION_LIMIT", "Ya hay 20 invitaciones pendientes. Revoca una para poder invitar a otra persona.");
    const { token, hash } = newToken();
    const { rows } = await db.query<InvitationRow>(
      `INSERT INTO member_invitations (shop_id, created_by, name, email, role, permissions, discount_cap_pct, token_hash, barber_id, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() + interval '48 hours') RETURNING ${fields}`,
      [shopId, ownerId, name, email, role, permissions, discountCapPct, hash, barberId],
    );
    return { revoked: revoked.rows, invitation: invitationView(rows[0]!), url: `${webUrl}/invitacion/${token}` };
  });
}

export async function revoke(shopId: string, id: string) {
  const result = await withShop(shopId, (db) => db.query(
    `UPDATE member_invitations SET revoked_at = now() WHERE shop_id = $1 AND id = $2 AND ${pending}`, [shopId, id],
  ));
  if (!result.rowCount) throw invalid();
}

// Las transacciones de cuenta necesitan api_user, igual que register y resetPassword.
async function accountTransaction<T>(fn: (db: Db) => Promise<T>) {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    broken = await rollbackFailed(client);
    throw err;
  } finally {
    client.release(broken);
  }
}

/** Sin cambios solicitados se quita el acceso. Bloquear la cuenta serializa bajas en dos barberías. */
export function changeMember(shopId: string, actor: string, id: string, changes?: UpdateMemberBody) {
  return accountTransaction(async (db) => {
    const { rows } = await db.query(
      `SELECT m.role FROM shop_members m JOIN owners o ON o.id = m.owner_id
       WHERE m.shop_id = $1 AND m.owner_id = $2 FOR UPDATE OF o, m`, [shopId, id],
    );
    if (!rows.length) throw new TeamError(404, "NOT_FOUND", "No encontramos a esa persona en el equipo.");
    const role = rows[0].role as Role;
    if (!ROLES[role].invite || id === actor) throw new TeamError(403, "FORBIDDEN", "No puedes cambiar el acceso del dueño.");
    if (changes && !ROLES[role].editable) {
      throw new TeamError(400, "FIXED_ROLE", "Para cambiar la ficha, quita el acceso e invita de nuevo.");
    }
    if (changes) {
      await db.query(
        `UPDATE shop_members SET permissions = COALESCE($3, permissions), discount_cap_pct = COALESCE($4, discount_cap_pct)
         WHERE shop_id = $1 AND owner_id = $2 AND role = $5`, [shopId, id, changes.permissions, changes.discountCapPct, role],
      );
    } else {
      await db.query("DELETE FROM shop_members WHERE shop_id = $1 AND owner_id = $2 AND role = $3", [shopId, id, role]);
      await db.query("DELETE FROM owner_sessions WHERE owner_id = $1 AND NOT EXISTS (SELECT 1 FROM shop_members WHERE owner_id = $1)", [id]);
    }
  });
}

export async function previewInvitation(token: string) {
  const { rows } = await pool.query<{ shopName: string; name: string; email: string; role: Role }>(
    `SELECT s.name AS "shopName", i.name, i.email, i.role FROM member_invitations i JOIN shops s ON s.id = i.shop_id
     WHERE i.token_hash = $1 AND ${pending}`, [hashToken(token)],
  );
  if (!rows[0]) throw invalid();
  return rows[0];
}

export async function acceptInvitation(token: string, owner: OwnerView | undefined, body?: AcceptInvitationBody) {
  // No retener la conexión ni el bloqueo durante scrypt.
  const passwordHash = body && await hashPassword(body.password);
  return accountTransaction(async (db) => {
    const { rows } = await db.query<Pick<PendingInvitation, "role" | "email" | "barberId" | "permissions" | "discountCapPct"> & { shopId: string }>(
      `UPDATE member_invitations SET used_at = clock_timestamp() WHERE token_hash = $1 AND ${pending}
       RETURNING shop_id AS "shopId", email, role, barber_id AS "barberId", permissions, discount_cap_pct AS "discountCapPct"`, [hashToken(token)],
    );
    const invitation = rows[0];
    if (!invitation) throw invalid();
    const { shopId, email, role, permissions, discountCapPct } = invitation;
    let ownerId: string;
    if (owner) {
      if (owner.email !== email) throw new TeamError(403, "FORBIDDEN", "Esta invitación es para otro correo.");
      ownerId = owner.id;
    } else {
      const created = await db.query<{ id: string }>(
        `INSERT INTO owners (name, email, password_hash) VALUES ($1, $2, $3)
         ON CONFLICT (email) DO NOTHING RETURNING id`, [body!.name, email, passwordHash],
      );
      if (!created.rows[0]) throw new TeamError(409, "ACCOUNT_EXISTS", "Ya tienes una cuenta con ese correo. Inicia sesión y abre el enlace otra vez.");
      ownerId = created.rows[0].id;
    }
    const joined = await db.query(
      `INSERT INTO shop_members (shop_id, owner_id, role, permissions, discount_cap_pct, barber_id)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`, [shopId, ownerId, role, permissions, discountCapPct, invitation.barberId],
    );
    if (!joined.rowCount) throw alreadyMember();
    return { ownerId, shopId };
  });
}
