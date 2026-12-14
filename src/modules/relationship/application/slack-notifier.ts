// Avisos internos do Relacionamento no Slack (DM para o dono e resumo no canal). Usa o bot do CRM com o
// secret SLACK_BOT_TOKEN (escopos chat:write, users:read, users:read.email, im:write). Sem token, desligado.
// Nunca envia dado financeiro nem contato do cliente.

export type SlackNotifier = Readonly<{
  configured: boolean;
  sendDirect(email: string | null | undefined, text: string): Promise<boolean>;
  sendChannel(channel: string, text: string): Promise<boolean>;
}>;

type Fetch = typeof fetch;

export function createSlackNotifier(token: string | undefined, fetcher: Fetch = fetch): SlackNotifier {
  const configured = Boolean(token && token.startsWith("xoxb-"));
  const userCache = new Map<string, string | null>();
  async function call(method: string, body: Record<string, unknown>) {
    const response = await fetcher(`https://slack.com/api/${method}`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null) as { ok?: boolean; user?: { id?: string }; error?: string } | null;
    return payload ?? { ok: false };
  }
  async function userId(email: string) {
    if (userCache.has(email)) return userCache.get(email) ?? null;
    const response = await fetcher(`https://slack.com/api/users.lookupByEmail?email=${encodeURIComponent(email)}`, { headers: { authorization: `Bearer ${token}` } });
    const payload = await response.json().catch(() => null) as { ok?: boolean; user?: { id?: string } } | null;
    const id = payload?.ok ? payload.user?.id ?? null : null;
    userCache.set(email, id);
    return id;
  }
  return Object.freeze({
    configured,
    async sendDirect(email, text) {
      if (!configured || !email) return false;
      const id = await userId(email);
      if (!id) return false;
      return Boolean((await call("chat.postMessage", { channel: id, text, unfurl_links: false, unfurl_media: false })).ok);
    },
    async sendChannel(channel, text) {
      if (!configured || !channel.trim()) return false;
      return Boolean((await call("chat.postMessage", { channel: channel.trim().replace(/^#/, ""), text, unfurl_links: false, unfurl_media: false })).ok);
    },
  });
}

let singleton: SlackNotifier | undefined;
export function getSlackNotifier(): SlackNotifier {
  singleton ??= createSlackNotifier(process.env.SLACK_BOT_TOKEN?.trim());
  return singleton;
}
