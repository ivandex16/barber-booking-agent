import type { PanelBarber, TeamMember } from "../../../src/api/contract";

type Access = Pick<TeamMember, "barberId">;

export function freeBarbers<T extends Pick<PanelBarber, "id" | "active">>(
  barbers: T[], team: { members: Access[]; invitations: Access[] },
) {
  const occupied = new Set([...team.members, ...team.invitations].map((m) => m.barberId));
  return barbers.filter((b) => b.active && !occupied.has(b.id));
}
