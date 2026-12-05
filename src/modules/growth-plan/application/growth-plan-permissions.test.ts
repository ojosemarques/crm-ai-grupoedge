import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { defaultRoleDefinitions } from "@/modules/users/permissions/default-role-definitions";
import { AccessRoleKeys, PermissionKeys } from "@/modules/users/permissions/permission-keys";

const growth = [PermissionKeys.GROWTH_PLAN_READ, PermissionKeys.GROWTH_PLAN_MANAGE, PermissionKeys.GROWTH_PLAN_PUBLISH] as const;
const grantsOf = (key: string) => new Set(defaultRoleDefinitions.find((role) => role.key === key)?.grants.map(([permission]) => permission) ?? []);

describe("permissões de Metas e Forecasting", () => {
  it("define as três chaves", () => {
    expect(growth).toEqual(["growthplan.read", "growthplan.manage", "growthplan.publish"]);
  });

  it("administrador tem tudo; gestor lê e gerencia; visualizador só lê; SDR e closer nada", () => {
    const expected: Record<string, readonly string[]> = {
      [AccessRoleKeys.ADMINISTRATOR]: growth,
      [AccessRoleKeys.COMMERCIAL_MANAGER]: [PermissionKeys.GROWTH_PLAN_READ, PermissionKeys.GROWTH_PLAN_MANAGE],
      [AccessRoleKeys.VIEWER]: [PermissionKeys.GROWTH_PLAN_READ],
      [AccessRoleKeys.SDR]: [],
      [AccessRoleKeys.CLOSER]: [],
    };
    for (const [role, keys] of Object.entries(expected)) {
      const grants = grantsOf(role);
      expect(growth.filter((key) => grants.has(key)), role).toEqual(keys);
    }
  });

  it("a migration concede o mesmo mapa aos papéis existentes", () => {
    const sql = readFileSync(join(process.cwd(), "prisma/migrations/20261205190000_growth_plan_targets_forecast/migration.sql"), "utf8");
    expect(sql).toContain("role.key = 'administrator' AND permission.key IN ('growthplan.read', 'growthplan.manage', 'growthplan.publish')");
    expect(sql).toContain("role.key = 'commercial_manager' AND permission.key IN ('growthplan.read', 'growthplan.manage')");
    expect(sql).toContain("role.key = 'viewer' AND permission.key = 'growthplan.read'");
    expect(sql).not.toMatch(/role\.key = '(sdr|closer)'/);
  });

  it("as rotas exigem autenticação e origem, e o serviço checa a permissão por ação", () => {
    const route = readFileSync(join(process.cwd(), "src/app/api/growth-plan/route.ts"), "utf8");
    expect(route).toContain("requireApiAuthentication");
    expect(route).toContain("assertSameOrigin");
    const service = readFileSync(join(process.cwd(), "src/modules/growth-plan/application/growth-plan-service.ts"), "utf8");
    expect(service).toContain("PUBLISH: PermissionKeys.GROWTH_PLAN_PUBLISH, NEW_VERSION: PermissionKeys.GROWTH_PLAN_PUBLISH, RETIRE: PermissionKeys.GROWTH_PLAN_PUBLISH");
    expect(service).toContain("assertAuthorized(context, PermissionKeys.GROWTH_PLAN_READ");
  });
});
