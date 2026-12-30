import { PERMISSIONS, STAFF_PERMISSIONS } from "../src/api/contract";
import { can } from "../web/src/panel/permissions";

test.each(PERMISSIONS)("acceso a $key según el rol y los permisos asignados", ({ key, initial }) => {
  expect(can({ role: "owner", permissions: [] }, key)).toBe(true);
  expect(can({ role: "staff", permissions: STAFF_PERMISSIONS }, key)).toBe(initial);
  expect(can({ role: "staff", permissions: [] }, key)).toBe(false);
  expect(can({ role: "staff", permissions: [key] }, key)).toBe(true);
});
