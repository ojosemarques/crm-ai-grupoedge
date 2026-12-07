import { ApplicationError } from "@/shared/core/errors/application-error";

type Environment = Readonly<Record<string, string | undefined>>;

/** Uma conta Fathom de vendedor: cada uma tem a própria API key e o próprio webhook. */
export type FathomSellerAccount = Readonly<{
  key: string;
  workspaceId: string;
  memberId: string;
  apiKey: string | null;
  webhookSecret: string | null;
}>;

const SELLER_KEY = /^[a-z][a-z0-9-]{1,31}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function secretName(sellerKey: string, suffix: "API_KEY" | "WEBHOOK_SECRET") {
  return `FATHOM_${sellerKey.toUpperCase().replace(/-/g, "_")}_${suffix}`;
}

/**
 * `FATHOM_WORKSPACE_ID` + `FATHOM_SELLERS` ("ede=<memberId>,jhon=<memberId>") definem as contas;
 * os segredos ficam em `FATHOM_<VENDEDOR>_API_KEY` e `FATHOM_<VENDEDOR>_WEBHOOK_SECRET`.
 */
export function readFathomSellerAccounts(environment: Environment = process.env): readonly FathomSellerAccount[] {
  const workspaceId = environment.FATHOM_WORKSPACE_ID?.trim() ?? "";
  const sellers = environment.FATHOM_SELLERS?.trim() ?? "";
  if (!UUID.test(workspaceId) || !sellers) return [];
  return sellers.split(",").flatMap((entry) => {
    const [rawKey, rawMember] = entry.split("=");
    const key = rawKey?.trim().toLowerCase() ?? "";
    const memberId = rawMember?.trim() ?? "";
    if (!SELLER_KEY.test(key) || !UUID.test(memberId)) return [];
    return [{
      key,
      workspaceId,
      memberId,
      apiKey: environment[secretName(key, "API_KEY")]?.trim() || null,
      webhookSecret: environment[secretName(key, "WEBHOOK_SECRET")]?.trim() || null,
    }];
  });
}

export function requireFathomSellerAccount(sellerKey: string, environment: Environment = process.env): FathomSellerAccount {
  const account = readFathomSellerAccounts(environment).find((item) => item.key === sellerKey.trim().toLowerCase());
  if (!account) throw new ApplicationError("Webhook do Fathom não encontrado.", { code: "FATHOM_SELLER_NOT_FOUND", statusCode: 404, expose: true });
  return account;
}
