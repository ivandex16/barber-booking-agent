import { http, HttpResponse } from "msw";
import { AcceptInvitationBody, ALL_PERMISSIONS, NewInvitationBody, STAFF_CAP, STAFF_PERMISSIONS, UpdateMemberBody,
  type PendingInvitation, type TeamMember } from "@contract";
import { currentAccount, joinTeam, mockOwner } from "./mfa";

const team = "/api/panel/api/shops/filo/team";
const publicLink = "/api/auth/invitations/:token";
const error = (status: number, error: string, message: string) => HttpResponse.json({ error, message }, { status });
const invalid = () => error(404, "INVITATION_INVALID", "Este enlace ya no sirve. Pídele uno nuevo al dueño.");
const forbidden = () => error(403, "FORBIDDEN", "No puedes cambiar el acceso del dueño.");
const bad = () => error(400, "invalid_arguments", "Revisa los datos.");
const done = () => new HttpResponse(null, { status: 204 });
const staff = { role: "staff" as const, permissions: STAFF_PERMISSIONS, discountCapPct: STAFF_CAP };
const members: TeamMember[] = [
  { id: "00000000-0000-4000-8000-000000000001", name: "Dueño de prueba", email: "dueno@example.invalid",
    role: "owner", permissions: ALL_PERMISSIONS, discountCapPct: null, mfaEnabled: false },
  { ...staff, id: crypto.randomUUID(), name: "Ana", email: "ana@example.invalid", mfaEnabled: true },
];
const expires = () => new Date(Date.now() + 48 * 3600000).toISOString();
export const MOCK_INVITATIONS = { valid: "invitacion-valida", expired: "invitacion-vencida" };
const links = new Map<string, PendingInvitation>([
  [MOCK_INVITATIONS.valid, { ...staff, id: crypto.randomUUID(), name: "Luis", email: "luis@example.invalid", expiresAt: expires() }],
  [MOCK_INVITATIONS.expired, { ...staff, id: crypto.randomUUID(), name: "Eva", email: "eva@example.invalid", expiresAt: new Date(0).toISOString() }],
]);
const pending = (i: PendingInvitation) => Date.parse(i.expiresAt) > Date.now();

export const teamHandlers = [
  http.all(/\/api\/panel\/api\/shops\/(?:filo|norte)\/team(?:\/.*)?$/, ({ request }) => {
    if (!currentAccount()) return error(401, "UNAUTHENTICATED", "Inicia sesión para continuar.");
    if (!new URL(request.url).pathname.startsWith(team) || !mockOwner("filo")) return forbidden();
  }),
  http.get(team, () => HttpResponse.json({ members, invitations: [...links.values()].filter(pending) })),
  http.post(`${team}/invitations`, async ({ request }) => {
    const body = NewInvitationBody.safeParse(await request.json());
    if (!body.success) return bad();
    if (members.some((m) => m.email === body.data.email)) return error(409, "ALREADY_MEMBER", "Ya pertenece al equipo.");
    for (const [key, i] of links) if (i.email === body.data.email) links.delete(key);
    if ([...links.values()].filter(pending).length >= 20) return error(409, "INVITATION_LIMIT", "Ya hay 20 invitaciones pendientes.");
    const invitation = { ...body.data, id: crypto.randomUUID(), expiresAt: expires() };
    const token = crypto.randomUUID();
    links.set(token, invitation);
    return HttpResponse.json({ invitation, url: `${location.origin}/invitacion/${token}` }, { status: 201 });
  }),
  http.delete(`${team}/invitations/:id`, ({ params }) => {
    for (const [key, i] of links) if (i.id === params.id && pending(i)) {
      links.delete(key);
      return done();
    }
    return invalid();
  }),
  http.patch(`${team}/:id`, async ({ request, params }) => {
    const member = members.find((m) => m.id === params.id);
    if (!member) return error(404, "NOT_FOUND", "No encontramos a esa persona.");
    if (member.role === "owner") return forbidden();
    const body = UpdateMemberBody.safeParse(await request.json());
    if (!body.success) return bad();
    Object.assign(member, body.data);
    return done();
  }),
  http.delete(`${team}/:id`, ({ params }) => {
    const index = members.findIndex((m) => m.id === params.id);
    if (index < 0) return error(404, "NOT_FOUND", "No encontramos a esa persona.");
    if (members[index]?.role === "owner") return forbidden();
    members.splice(index, 1);
    return done();
  }),
  http.get(publicLink, ({ params }) => {
    const i = links.get(String(params.token));
    return i && pending(i) ? HttpResponse.json({ name: i.name, email: i.email, role: i.role, shopName: "Barbería de prueba" }) : invalid();
  }),
  http.post(`${publicLink}/accept`, async ({ params, request }) => {
    const i = links.get(String(params.token));
    if (!i || !pending(i)) return invalid();
    const account = currentAccount();
    if (account && account !== i.email) return error(403, "FORBIDDEN", "Esta invitación es para otro correo.");
    const body = account ? null : AcceptInvitationBody.safeParse(await request.json());
    if (body && !body.success) return bad();
    const member = { role: i.role, permissions: i.permissions, discountCapPct: i.discountCapPct,
      email: i.email, name: body?.data?.name ?? i.name, id: crypto.randomUUID(), mfaEnabled: false };
    links.delete(String(params.token));
    members.push(member);
    return HttpResponse.json(joinTeam(member));
  }),
];
