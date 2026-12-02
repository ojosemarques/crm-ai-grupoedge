import { describe, expect, it, vi } from "vitest";
import { MetaAdsReadAdapter } from "@/modules/integrations/application/meta-ads-read-adapter";
import { z } from "zod";

const config = { graphApiVersion: "v26.0" as const, selectedAccountIds: ["act_123456"], initialSince: "2026-09-01", lookbackDays: 7, pageSize: 100, requestTimeoutMs: 2_000 };
const credentials = { accessToken: "test-only-token", appSecret: "test-only-secret" };
const ok = (value: unknown, headers?: HeadersInit) => new Response(JSON.stringify(value), { status: 200, ...(headers ? { headers } : {}) });

describe("CRM-40 adaptador Meta Ads somente leitura", () => {
  it("restricts discovery to the approved accounts without requesting business_management fields", async () => {
    const requestedFields: string[] = [];
    const adapter = new MetaAdsReadAdapter({ fetcher: async (input) => {
      const url = new URL(String(input)); const path = url.pathname;
      requestedFields.push(url.searchParams.get("fields") ?? "");
      if (path.endsWith("/me")) return ok({ id: "123456" });
      if (path.endsWith("/me/adaccounts")) return ok({ data: [{ id: "act_123456", name: "Selecionada", business: { id: "777777" } }, { id: "act_654321", name: "Outra", business: { id: "888888" } }] });
      return ok({ id: "act_123456", name: "Selecionada", business: { id: "888888" } });
    } });
    const scoped = { ...config, businessId: "777777" };
    expect((await adapter.testConnection(scoped, credentials)).accounts.map((item) => item.id)).toEqual(["act_123456"]);
    expect(requestedFields.every((fields) => !fields.includes("business"))).toBe(true);
  });
  it("accepts a system identity without a public profile name and still validates account access", async () => {
    const fetcher = vi.fn(async (input: string | URL | Request) => new URL(String(input)).pathname.endsWith("/me")
      ? ok({ id: "123456" })
      : ok({ data: [{ id: "act_123456", name: "Conta Fixture", currency: "BRL" }] }));
    const result = await new MetaAdsReadAdapter({ fetcher }).testConnection(config, credentials);
    expect(result.identity).toEqual({ id: "123456" });
    expect(result.accounts[0]?.id).toBe("act_123456");
    expect(fetcher).toHaveBeenCalledTimes(2);
  });
  it("reads accounts of another BM with their own token and without the primary app secret proof", async () => {
    const calls: Array<{ path: string; auth: string; proof: string | null }> = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input));
      calls.push({ path: url.pathname, auth: String((init?.headers as Record<string, string>).Authorization), proof: url.searchParams.get("appsecret_proof") });
      if (url.pathname.endsWith("/me")) return ok({ id: "123456" });
      if (url.pathname.endsWith("/me/adaccounts")) return ok({ data: [{ id: "act_123456", name: "Conta principal" }] });
      return ok({ id: "act_999999", account_id: "999999", name: "Conta de outra BM" });
    });
    const scoped = { ...config, selectedAccountIds: ["act_123456", "act_999999"] };
    const multi = { ...credentials, accountCredentials: { act_999999: { accessToken: "other-bm-token", appSecret: null } } };
    const result = await new MetaAdsReadAdapter({ fetcher }).testConnection(scoped, multi);
    expect(result.accounts.map((item) => item.id)).toEqual(["act_123456", "act_999999"]);
    const extra = calls.find((call) => call.path.endsWith("/act_999999"));
    expect(extra).toEqual({ path: "/v26.0/act_999999", auth: "Bearer other-bm-token", proof: null });
    expect(calls.filter((call) => !call.path.endsWith("/act_999999")).every((call) => call.auth === "Bearer test-only-token" && call.proof)).toBe(true);
  });
  it("reports only known contract fields without returning rejected values", () => {
    const parsed = z.object({ name: z.number(), access_token: z.number() }).safeParse({ name: "private-name", access_token: "private-token" });
    if (parsed.success) throw new Error("Expected invalid fixture");
    const failure = new MetaAdsReadAdapter().classifyError(parsed.error);
    expect(failure.safeMessage).toContain("Campos: name.");
    expect(JSON.stringify(failure)).not.toMatch(/private-name|private-token|access_token/);
  });
  it("usa origem fixa, GET, bearer server-side e paginação por cursor", async () => {
    const calls: Array<{ url: URL; init?: RequestInit }> = [];
    const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = new URL(String(input)); calls.push({ url, ...(init ? { init } : {}) });
      if (url.pathname.endsWith("/me")) return ok({ id: "123456", name: "Usuário teste" });
      if (!url.searchParams.has("after")) return ok({ data: [{ id: "act_123456", account_id: "123456", name: "Conta A", currency: "BRL", timezone_name: "America/Sao_Paulo" }], paging: { next: "https://untrusted.example/?access_token=must-not-follow", cursors: { after: "cursor-safe" } } });
      return ok({ data: [{ id: "act_654321", account_id: "654321", name: "Conta B", currency: "BRL", timezone_name: "America/Sao_Paulo" }], paging: { cursors: { after: "terminal-cursor" } } });
    });
    const result = await new MetaAdsReadAdapter({ fetcher }).testConnection({ ...config, selectedAccountIds: [] }, credentials);
    expect(result.accounts).toHaveLength(2);
    expect(calls).toHaveLength(3);
    expect(calls.every(({ url }) => url.origin === "https://graph.facebook.com" && url.pathname.startsWith("/v26.0/"))).toBe(true);
    expect(calls.every(({ init }) => init?.method === "GET")).toBe(true);
    expect(calls[0]?.init?.headers).toMatchObject({ Authorization: "Bearer test-only-token" });
    expect(JSON.stringify(result)).not.toContain("test-only-token");
  });

  it("interrompe paginação cíclica ou sem cursor sem seguir paging.next", async () => {
    for (const missing of [false, true]) {
      let calls = 0;
      const adapter = new MetaAdsReadAdapter({ fetcher: async (input) => {
        calls += 1;
        if (new URL(String(input)).pathname.endsWith("/me")) return ok({ id: "123456" });
        return ok({ data: [], paging: { next: "https://untrusted.example", ...(missing ? {} : { cursors: { after: "same-cursor" } }) } });
      } });
      await expect(adapter.testConnection(config, credentials)).rejects.toMatchObject({ failure: { code: missing ? "META_CURSOR_MISSING" : "META_CURSOR_LOOP" } });
      expect(calls).toBe(missing ? 2 : 3);
    }
  });

  it("respeita Retry-After e não devolve segredo no erro", async () => {
    const delays: number[] = [];
    let attempts = 0;
    const adapter = new MetaAdsReadAdapter({ random: () => 0, sleep: async (milliseconds) => { delays.push(milliseconds); }, fetcher: async (input) => {
      attempts += 1;
      if (attempts === 1) return new Response(JSON.stringify({ error: { message: "token hidden", code: 4 } }), { status: 429, headers: { "retry-after": "3" } });
      return new URL(String(input)).pathname.endsWith("/me") ? ok({ id: "123456", name: "Usuário teste" }) : ok({ data: [] });
    } });
    await expect(adapter.testConnection({ ...config, selectedAccountIds: [] }, credentials)).resolves.toMatchObject({ identity: { id: "123456" } });
    expect(delays).toEqual([3_000]);
  });

  it.each([undefined, false])("repete código Meta 2 com HTTP 400 mesmo com is_transient=%s", async (isTransient) => {
    let attempts = 0;
    const sleep = vi.fn().mockResolvedValue(undefined);
    const adapter = new MetaAdsReadAdapter({ random: () => 0, sleep, fetcher: async () => {
      attempts += 1;
      return new Response(JSON.stringify({ error: { code: 2, error_subcode: 1504044, ...(isTransient === undefined ? {} : { is_transient: isTransient }), message: "provider diagnostic must stay private" } }), { status: 400 });
    } });
    await expect(adapter.testConnection(config, credentials)).rejects.toMatchObject({ failure: {
      classification: "TRANSIENT", code: "META_TRANSIENT_400_2_1504044",
    } });
    expect(attempts).toBe(3);
    expect(sleep.mock.calls.map(call => call[0])).toEqual([1_000, 2_000]);
  });

  it("recupera uma consulta após indisponibilidade temporária sem avançar com erro", async () => {
    let attempts = 0;
    const adapter = new MetaAdsReadAdapter({ random: () => 0, sleep: async () => undefined, fetcher: async input => {
      attempts += 1;
      if (attempts === 1) return new Response(JSON.stringify({ error: { code: 2, error_subcode: 1504044 } }), { status: 400 });
      return new URL(String(input)).pathname.endsWith("/me") ? ok({ id: "123456" }) : ok({ data: [] });
    } });
    await expect(adapter.testConnection({ ...config, selectedAccountIds: [] }, credentials)).resolves.toMatchObject({ identity: { id: "123456" } });
    expect(attempts).toBe(3);
  });

  it("devolve falhas lentas ao agendador sem ultrapassar o tempo seguro com novas tentativas", async () => {
    let clock = 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => clock);
    const sleep = vi.fn().mockResolvedValue(undefined);
    const fetcher = vi.fn(async () => {
      clock += 30_000;
      return new Response(JSON.stringify({ error: { code: 2, error_subcode: 1504044 } }), { status: 400 });
    });
    const adapter = new MetaAdsReadAdapter({ random: () => 0, sleep, fetcher });
    await expect(adapter.testConnection({ ...config, requestTimeoutMs: 30_000 }, credentials)).rejects.toMatchObject({ failure: { classification: "TRANSIENT" } });
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });

  it("classifica autenticação, payload inválido e resposta grande", async () => {
    const auth = new MetaAdsReadAdapter({ fetcher: async () => new Response(JSON.stringify({ error: { code: 190 } }), { status: 401 }) });
    await expect(auth.testConnection(config, credentials)).rejects.toMatchObject({ failure: { classification: "AUTHENTICATION" } });
    const malformed = new MetaAdsReadAdapter({ fetcher: async () => ok({ unexpected: true }) });
    await expect(malformed.testConnection(config, credentials)).rejects.toBeTruthy();
    const large = new MetaAdsReadAdapter({ fetcher: async () => ok({}, { "content-length": String(2 * 1024 * 1024 + 1) }) });
    await expect(large.testConnection(config, credentials)).rejects.toMatchObject({ failure: { code: "META_RESPONSE_TOO_LARGE" } });
  });

  it("usa redirect manual compatível com Workers e rejeita redirecionamentos", async () => {
    const fetcher = vi.fn(async (_input: string | URL | Request, init?: RequestInit) => {
      expect(init?.redirect).toBe("manual");
      return new Response(null, { status: 302, headers: { location: "https://example.invalid" } });
    });
    const adapter = new MetaAdsReadAdapter({ fetcher });
    await expect(adapter.testConnection(config, credentials)).rejects.toMatchObject({ failure: { code: "META_REDIRECT_REJECTED" } });
  });

  it("normaliza hierarquia e insights sem executar escrita externa", async () => {
    const methods: string[] = [];
    const fetcher = async (input: string | URL | Request, init?: RequestInit) => {
      methods.push(String(init?.method)); const url = new URL(String(input)); const path = url.pathname;
      const batch = init?.body ? JSON.parse(new URLSearchParams(String(init.body)).get("batch")!) as { method: string; relative_url: string }[] : [];
      const ids = batch.map((operation) => operation.relative_url.split("?")[0]);
      if (path.endsWith("/act_123456")) return ok({ id: "act_123456", account_id: "123456", name: "Conta A", account_status: 1, currency: "BRL", timezone_name: "America/Sao_Paulo" });
      if (ids.join(",") === "200001") return ok([{ code: 200, body: JSON.stringify({ id: "200001", account_id: "123456", name: "Campanha", status: "ACTIVE", start_time: "2026-09-01T00:00:00-0300" }) }]);
      if (ids.join(",") === "400001" && batch[0]!.relative_url.includes("created_time")) return ok([{ code: 200, body: JSON.stringify({ id: "400001", created_time: "2026-08-30T10:00:00-0300", effective_status: "ACTIVE", creative: { id: "500001", object_type: "VIDEO", title: "Título", body: "Texto principal", call_to_action_type: "LEARN_MORE", thumbnail_url: "https://cdn.example/thumb.jpg", video_id: "900001", object_story_spec: { video_data: { call_to_action: { type: "LEARN_MORE", value: { link: "https://site.example/?utm_content=400001", lead_gen_form_id: "2676825646099448" } } } } } }) }]);
      if (ids.join(",") === "300001" && batch[0]!.relative_url.includes("targeting")) return ok([{ code: 200, body: JSON.stringify({ id: "300001", effective_status: "PAUSED", optimization_goal: "LEAD_GENERATION", daily_budget: "5000", targeting: { age_min: 30, age_max: 65, geo_locations: { countries: ["BR"] }, publisher_platforms: ["instagram"] } }) }]);
      if (ids.join(",") === "300001") return ok([{ code: 200, body: JSON.stringify({ id: "300001", campaign_id: "200001", name: "Conjunto", status: "PAUSED" }) }]);
      if (ids.join(",") === "400001") return ok([{ code: 200, body: JSON.stringify({ id: "400001", adset_id: "300001", name: "Anúncio", status: "ACTIVE", creative: { id: "500001", name: "Criativo" } }) }]);
      if (!path.endsWith("/insights")) throw new Error("Unexpected full catalog request");
      return ok({ data: [{ account_id: "123456", account_name: "Conta A", account_currency: "BRL", campaign_id: "200001", campaign_name: "Campanha", adset_id: "300001", adset_name: "Conjunto", ad_id: "400001", ad_name: "Anúncio", date_start: "2026-09-01", date_stop: "2026-09-01", spend: "10.25", impressions: "100", clicks: "8", actions: [{ action_type: "lead", value: "2" }], video_p25_watched_actions: [{ action_type: "video_view", value: "40" }], video_avg_time_watched_actions: [{ action_type: "video_view", value: "7.6" }] }] });
    };
    const result = await new MetaAdsReadAdapter({ fetcher }).pull(config, credentials, { since: "2026-09-01", until: "2026-09-02" });
    expect(result.hierarchy).toMatchObject({ accounts: [{ id: "act_123456" }], campaigns: [{ id: "200001" }], adSets: [{ id: "300001" }], ads: [{ id: "400001" }] });
    expect(result.insights[0]!.actions).toEqual([{ action_type: "lead", value: "2" }, { action_type: "video_p25", value: "40" }, { action_type: "video_avg_time_seconds", value: "8" }]);
    expect(result.hierarchy.ads[0]).toMatchObject({ details: { format: "video", title: "Título", body: "Texto principal", callToAction: "LEARN_MORE", linkUrl: "https://site.example/?utm_content=400001", thumbnailUrl: "https://cdn.example/thumb.jpg", videoId: "900001", leadFormId: "2676825646099448", effectiveStatus: "ACTIVE" } });
    expect(result.hierarchy.adSets[0]).toMatchObject({ details: { optimizationGoal: "LEAD_GENERATION", dailyBudgetCents: 5000, audience: { ageMin: 30, ageMax: 65, countries: ["BR"] }, placements: { publisherPlatforms: ["instagram"], automatic: false } } });
    expect(methods).toEqual(["GET", "GET", "POST", "POST", "POST", "POST", "POST"]);
  });

  it("não varre catálogo em período sem entrega e rejeita insights de outra conta", async () => {
    for (const foreign of [false, true]) {
      const calls: string[] = [];
      const adapter = new MetaAdsReadAdapter({ fetcher: async (input) => {
        const path = new URL(String(input)).pathname; calls.push(path);
        if (path.endsWith("/act_123456")) return ok({ id: "act_123456", name: "Conta" });
        return ok({ data: foreign ? [{ account_id: "654321", campaign_id: "200001", adset_id: "300001", ad_id: "400001", date_start: "2026-09-01", date_stop: "2026-09-01" }] : [] });
      } });
      const result = adapter.pull(config, credentials, { since: "2026-09-01", until: "2026-09-01" });
      if (foreign) await expect(result).rejects.toMatchObject({ failure: { code: "META_ACCOUNT_ID_MISMATCH" } });
      else await expect(result).resolves.toMatchObject({ insights: [], hierarchy: { campaigns: [], adSets: [], ads: [] }, requestCount: 2 });
      expect(calls).toHaveLength(2);
    }
  });

  it("valida insights pelo account_id canônico quando ele difere do ID do ativo", async () => {
    const adapter = new MetaAdsReadAdapter({ fetcher: async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path.endsWith("/act_123456")) return ok({ id: "act_123456", account_id: "789012", name: "Conta" });
      if (path.endsWith("/insights")) return ok({ data: [{ account_id: "789012", campaign_id: "200001", adset_id: "300001", ad_id: "400001", date_start: "2026-09-01", date_stop: "2026-09-01" }] });
      const batch = JSON.parse(new URLSearchParams(String(init?.body)).get("batch")!) as { relative_url: string }[];
      const objects: Record<string, unknown> = {
        "200001": { id: "200001", account_id: "789012", name: "Campanha" },
        "300001": { id: "300001", campaign_id: "200001", name: "Conjunto" },
        "400001": { id: "400001", adset_id: "300001", name: "Anúncio" },
      };
      return ok(batch.map(({ relative_url }) => ({ code: 200, body: JSON.stringify(objects[relative_url.split("?")[0]!]!) })));
    } });
    await expect(adapter.pull(config, credentials, { since: "2026-09-01", until: "2026-09-01" })).resolves.toMatchObject({
      hierarchy: { accounts: [{ id: "act_123456", account_id: "789012" }] },
      insights: [{ account_id: "789012" }],
    });
  });

  it("deduplica IDs e lê lotes de até 50 objetos referenciados no período", async () => {
    const batches: string[][] = [];
    const ads = Array.from({ length: 51 }, (_, index) => ({ id: String(400001 + index), adset_id: "300001", name: "Anúncio" }));
    const objects = new Map<string, unknown>([["200001", { id: "200001", name: "Campanha", account_id: "123456" }], ["300001", { id: "300001", name: "Conjunto", campaign_id: "200001" }], ...ads.map((ad) => [ad.id, ad] as [string, unknown])]);
    const adapter = new MetaAdsReadAdapter({ fetcher: async (input, init) => {
      const url = new URL(String(input));
      if (url.pathname.endsWith("/act_123456")) return ok({ id: "act_123456", name: "Conta" });
      if (url.pathname.endsWith("/insights")) return ok({ data: [...ads, ads[0]!].map((ad) => ({ account_id: "123456", campaign_id: "200001", adset_id: "300001", ad_id: ad.id, date_start: "2026-09-01", date_stop: "2026-09-01" })) });
      const batch = JSON.parse(new URLSearchParams(String(init?.body)).get("batch")!) as { method: string; relative_url: string }[];
      expect(batch.every((operation) => operation.method === "GET")).toBe(true);
      const ids = batch.map((operation) => operation.relative_url.split("?")[0]!); batches.push(ids);
      return ok(ids.map((id) => ({ code: 200, body: JSON.stringify(objects.get(id)) })));
    } });
    const result = await adapter.pull(config, credentials, { since: "2026-09-01", until: "2026-09-01" });
    expect(batches.map((batch) => batch.length)).toEqual([1, 1, 50, 1, 50, 1, 1]);
    expect(result.hierarchy.ads).toHaveLength(51);
    expect(result.requestCount).toBe(9);
  });
});
