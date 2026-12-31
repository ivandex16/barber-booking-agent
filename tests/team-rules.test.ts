import { freeBarbers } from "../web/src/panel/teamRules";

describe("Fichas disponibles para invitar a un barbero", () => {
  const active = { id: "andres", active: true };
  const empty = { members: [], invitations: [] };

  test("excluye una ficha inactiva aunque no tenga cuenta", () => {
    expect(freeBarbers([{ ...active, active: false }], empty)).toEqual([]);
  });

  test("excluye una ficha con cuenta", () => {
    expect(freeBarbers([active], { ...empty, members: [{ barberId: active.id }] })).toEqual([]);
  });

  test("excluye una ficha con invitación pendiente", () => {
    expect(freeBarbers([active], { ...empty, invitations: [{ barberId: active.id }] })).toEqual([]);
  });

  test("conserva la ficha activa libre cuando hay otras ocupadas", () => {
    const other = { id: "luis", active: true };
    const team = { ...empty, members: [{ barberId: other.id }] };
    expect(freeBarbers([other, active], team)).toEqual([active]);
  });

  test("las cuentas sin barberId no ocupan fichas", () => {
    expect(freeBarbers([active], { ...empty, members: [{}, { barberId: null }] })).toEqual([active]);
  });
});
