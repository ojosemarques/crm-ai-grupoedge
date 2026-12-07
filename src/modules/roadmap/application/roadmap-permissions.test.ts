import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { defaultRoleDefinitions } from "@/modules/users/permissions/default-role-definitions";
import { AccessRoleKeys, PermissionKeys } from "@/modules/users/permissions/permission-keys";

const roadmap = [PermissionKeys.ROADMAP_READ, PermissionKeys.ROADMAP_MANAGE, PermissionKeys.ROADMAP_APPROVE] as const;
const grantsOf = (key: string) => new Set(defaultRoleDefinitions.find((role) => role.key === key)?.grants.map(([permission]) => permission) ?? []);
const read = (path: string) => readFileSync(join(process.cwd(), path), "utf8");

describe("permissões do roadmap (Financeiro › Estratégia)", () => {
  it("define as três chaves", () => {
    expect(roadmap).toEqual(["roadmap.read", "roadmap.manage", "roadmap.approve"]);
  });

  it("administrador tem tudo; gestor lê e edita; visualizador, closer e SDR só leem", () => {
    const expected: Record<string, readonly string[]> = {
      [AccessRoleKeys.ADMINISTRATOR]: roadmap,
      [AccessRoleKeys.COMMERCIAL_MANAGER]: [PermissionKeys.ROADMAP_READ, PermissionKeys.ROADMAP_MANAGE],
      [AccessRoleKeys.VIEWER]: [PermissionKeys.ROADMAP_READ],
      [AccessRoleKeys.CLOSER]: [PermissionKeys.ROADMAP_READ],
      [AccessRoleKeys.SDR]: [PermissionKeys.ROADMAP_READ],
    };
    for (const [role, keys] of Object.entries(expected)) expect(roadmap.filter((key) => grantsOf(role).has(key)), role).toEqual(keys);
  });

  it("a migration concede o mesmo mapa e os grants do runtime (append-only sem UPDATE/DELETE)", () => {
    const sql = read("prisma/migrations/20261207120000_roadmap_estrategia/migration.sql");
    expect(sql).toContain("role.key = 'administrator' AND permission.key IN ('roadmap.read', 'roadmap.manage', 'roadmap.approve')");
    expect(sql).toContain("role.key = 'commercial_manager' AND permission.key IN ('roadmap.read', 'roadmap.manage')");
    expect(sql).toContain("role.key IN ('viewer', 'closer', 'sdr') AND permission.key = 'roadmap.read'");
    expect(sql).toContain(`GRANT SELECT, INSERT ON "roadmap_kpi_readings", "roadmap_checkins", "roadmap_events", "roadmap_snapshots" TO crm_politizai_runtime`);
    expect(sql).toMatch(/roadmap_reject_append_only_mutation/);
    expect(sql).not.toMatch(/GRANT[^;]*DELETE[^;]*"roadmap_(events|checkins|kpi_readings|snapshots)"/);
  });

  it("rotas exigem autenticação e origem; o serviço checa a permissão por ação", () => {
    for (const path of ["src/app/api/roadmap/route.ts", "src/app/api/roadmap/item/route.ts", "src/app/api/roadmap/export/route.ts", "src/app/api/roadmap/compare/route.ts"]) expect(read(path), path).toContain("requireApiAuthentication");
    expect(read("src/app/api/roadmap/route.ts")).toContain("assertSameOrigin");
    const service = read("src/modules/roadmap/application/roadmap-service.ts");
    expect(service).toContain(`action === "APPROVE" || action === "IMPORT" ? PermissionKeys.ROADMAP_APPROVE : PermissionKeys.ROADMAP_MANAGE`);
    expect(service).toContain("assertAuthorized(context, PermissionKeys.ROADMAP_READ");
  });

  it("o menu Estratégia fica no Financeiro, logo abaixo de Forecasting, com roadmap.read", () => {
    const shell = read("src/components/layout/app-shell.tsx");
    const forecasting = shell.indexOf(`{ href: "/financeiro/forecasting"`);
    const strategy = shell.indexOf(`{ href: "/financeiro/estrategia", icon: "dashboard", label: "Estratégia", permission: "roadmap.read" }`);
    expect(forecasting).toBeGreaterThan(0);
    expect(strategy).toBeGreaterThan(forecasting);
    expect(shell.slice(forecasting, strategy).split("\n").length).toBe(2);
  });
});
