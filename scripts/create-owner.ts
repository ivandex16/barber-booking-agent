// Hace a alguien dueño de una barbería que YA existe (ej. la demo 'filo'). Las barberías nuevas
// se crean solas al registrarse (POST /auth/register); esto es para las que vienen de antes.
//
//   PowerShell (una línea a la vez; PowerShell se come el "--" de "npm run x -- …", por eso va con npx):
//     $env:OWNER_PASSWORD="tu-clave-de-10-o-mas"
//     npx tsx --env-file-if-exists=.env scripts/create-owner.ts --shop filo --email tu@correo.com --name "Tu Nombre"
//     Remove-Item Env:OWNER_PASSWORD
//
// La contraseña va por variable de entorno (no por argumento) para que no quede en el historial de la terminal.
// Si el correo ya tiene cuenta, solo lo agrega como dueño de esa barbería (la contraseña no cambia).

import { normalizeEmail } from "../src/api/auth.service";
import { closeDb, pool } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { findShopBySlug } from "../src/api/shops";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const slug = arg("shop");
const email = arg("email") && normalizeEmail(arg("email")!);
const name = arg("name");
if (!slug || !email || !name) {
  console.error('Uso: npm run owner:create -- --shop <slug> --email <correo> --name "<nombre>"  (contraseña en OWNER_PASSWORD)');
  process.exit(1);
}

try {
  const shop = await findShopBySlug(slug);
  if (!shop) throw new Error(`No existe la barbería '${slug}'.`);

  const { rows } = await pool.query<{ id: string }>(`SELECT id FROM owners WHERE email = $1`, [email]);
  let ownerId = rows[0]?.id;
  if (!ownerId) {
    const password = process.env.OWNER_PASSWORD ?? "";
    if (password.length < 10) throw new Error("Pon una contraseña de 10 o más caracteres en OWNER_PASSWORD.");
    const { rows: created } = await pool.query<{ id: string }>(
      `INSERT INTO owners (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id`,
      [email, name, await hashPassword(password)],
    );
    ownerId = created[0]!.id;
    console.log(`Cuenta creada: ${email}`);
  } else {
    console.log(`La cuenta ${email} ya existía: solo se agrega como dueño.`);
  }
  await pool.query(
    `INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, 'owner') ON CONFLICT (shop_id, owner_id) DO UPDATE SET role = 'owner'`,
    [shop.id, ownerId],
  );
  console.log(`✅ ${email} es dueño de "${shop.name}" (${shop.slug}).`);
} catch (err) {
  console.error(`❌ ${(err as Error).message}`);
  process.exitCode = 1;
} finally {
  await closeDb();
}
