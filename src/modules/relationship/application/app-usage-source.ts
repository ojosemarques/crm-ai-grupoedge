import { Client } from "pg";

import type { ValueMetrics } from "../domain/weekly-report";

// Leitura do uso do app Politizai (só leitura, agregada). O app expõe funções no schema crm_reader para um
// papel próprio, sem acesso direto às tabelas. A conexão vem do secret POLITIZAI_APP_USAGE_DATABASE_URL;
// sem ele, a fonte fica desligada e o Relacionamento mostra "sem dado".

export type AppUsagePerson = Readonly<{ name: string; role: string | null; lastAccessAt: string | null }>;
export type AppUsageEntry = Readonly<{
  lastAccessAt: Date | null;
  activePeople7: number;
  activePeople30: number;
  activeDays7: number;
  totalPeople: number;
  modules: Record<string, number>;
  week: ValueMetrics;
  last30: ValueMetrics;
  people: readonly AppUsagePerson[];
}>;
export type AppTenant = Readonly<{ id: string; name: string; status: string | null; lastAccessAt: string | null }>;

export type AppUsageSource = Readonly<{
  configured: boolean;
  fetch(refs: readonly string[], now: Date): Promise<Map<string, AppUsageEntry>>;
  tenants(): Promise<readonly AppTenant[]>;
}>;

type RawEntry = {
  tenant_id: string;
  last_access_at: string | null;
  active_people_7: number;
  active_people_30: number;
  active_days_7: number;
  total_people: number;
  modules: Record<string, number> | null;
  week: Record<string, number> | null;
  last30: Record<string, number> | null;
  people: Array<{ name: string; role: string | null; last_access_at: string | null }> | null;
};

const metricMap: Readonly<Record<string, keyof ValueMetrics>> = {
  ai_runs: "aiActions",
  whatsapp_messages: "citizenMessages",
  demands_created: "demandsCreated",
  demands_resolved: "demandsResolved",
  agenda_events: "agendaEvents",
  contents: "contents",
  supporters: "supporters",
};

function metrics(raw: Record<string, number> | null): ValueMetrics {
  const result: ValueMetrics = {};
  for (const [key, value] of Object.entries(raw ?? {})) {
    const target = metricMap[key];
    if (target && Number.isFinite(Number(value))) result[target] = Number(value);
  }
  return result;
}

export function parseUsageRows(rows: readonly RawEntry[]): Map<string, AppUsageEntry> {
  const result = new Map<string, AppUsageEntry>();
  for (const row of rows) {
    result.set(row.tenant_id, {
      lastAccessAt: row.last_access_at ? new Date(row.last_access_at) : null,
      activePeople7: Number(row.active_people_7) || 0,
      activePeople30: Number(row.active_people_30) || 0,
      activeDays7: Math.min(7, Number(row.active_days_7) || 0),
      totalPeople: Number(row.total_people) || 0,
      modules: row.modules ?? {},
      week: metrics(row.week),
      last30: metrics(row.last30),
      people: (row.people ?? []).slice(0, 50).map((person) => ({ name: person.name, role: person.role, lastAccessAt: person.last_access_at })),
    });
  }
  return result;
}

export function createPostgresAppUsageSource(connectionString: string | undefined): AppUsageSource {
  const configured = Boolean(connectionString && /^postgres(ql)?:\/\//.test(connectionString));
  async function query<T>(sql: string, params: unknown[]): Promise<T[]> {
    if (!configured) return [];
    // O sslmode da URL faria o pg exigir verificação completa e ignorar a opção ssl abaixo: TLS fica sempre ligado.
    const url = new URL(connectionString!);
    url.searchParams.delete("sslmode");
    const client = new Client({ connectionString: url.toString(), connectionTimeoutMillis: 8_000, statement_timeout: 25_000, query_timeout: 25_000, ssl: { rejectUnauthorized: false } });
    await client.connect();
    try {
      const result = await client.query(sql, params);
      return result.rows as T[];
    } finally {
      await client.end().catch(() => undefined);
    }
  }
  return Object.freeze({
    configured,
    async fetch(refs: readonly string[], now: Date) {
      const ids = [...new Set(refs.filter((ref) => /^[0-9a-f-]{36}$/i.test(ref)))];
      if (!configured || ids.length === 0) return new Map<string, AppUsageEntry>();
      const rows = await query<{ data: RawEntry[] }>("select crm_reader.client_usage($1::uuid[], $2::timestamptz) as data", [ids, now.toISOString()]);
      return parseUsageRows(rows[0]?.data ?? []);
    },
    async tenants() {
      if (!configured) return [];
      const rows = await query<{ data: Array<{ id: string; name: string; status: string | null; last_access_at: string | null }> }>("select crm_reader.tenants() as data", []);
      return (rows[0]?.data ?? []).map((tenant) => ({ id: tenant.id, name: tenant.name, status: tenant.status, lastAccessAt: tenant.last_access_at }));
    },
  });
}

let singleton: AppUsageSource | undefined;
export function getAppUsageSource(): AppUsageSource {
  singleton ??= createPostgresAppUsageSource(process.env.POLITIZAI_APP_USAGE_DATABASE_URL?.trim());
  return singleton;
}
