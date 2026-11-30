import type { SecretResolver } from "./secret-resolver";
import { ApplicationError } from "@/shared/core/errors/application-error";
import { META_ADS_ACCESS_TOKEN_REFERENCE } from "../domain/meta-ads-contracts";

export const META_ADS_REPORTING_TOKEN_REFERENCE = "META_ADS_REPORTING_ACCESS_TOKEN";
export const META_ADS_REPORTING_WORKSPACE_REFERENCE = "META_ADS_REPORTING_WORKSPACE_ID";
export const META_ADS_REPORTING_APP_SECRET_REFERENCE = "META_ADS_REPORTING_APP_SECRET";
export const META_ADS_REPORTING_BUSINESS_REFERENCE = "META_ADS_REPORTING_BUSINESS_ID";
export const META_ADS_REPORTING_ACCOUNTS_REFERENCE = "META_ADS_REPORTING_ACCOUNT_IDS";
/** "act_1=META_ADS_REPORTING_ACCESS_TOKEN_X,act_2=..." maps accounts of other BMs to their own token secret. */
export const META_ADS_REPORTING_EXTRA_ACCOUNTS_REFERENCE = "META_ADS_REPORTING_EXTRA_ACCOUNTS";
const EXTRA_TOKEN_PREFIX = "META_ADS_REPORTING_ACCESS_TOKEN_";

export async function resolveMetaAdsExtraAccountTokens(secrets: SecretResolver): Promise<Record<string, string>> {
  const entries = (await secrets.resolve(META_ADS_REPORTING_EXTRA_ACCOUNTS_REFERENCE) ?? "").split(",").map((entry) => entry.trim()).filter(Boolean);
  const tokens: Record<string, string> = {};
  for (const entry of entries) {
    const [accountId, reference] = entry.split("=").map((part) => part.trim());
    if (!accountId || !/^act_[0-9]{3,40}$/.test(accountId) || !reference?.startsWith(EXTRA_TOKEN_PREFIX)) continue;
    const token = await secrets.resolve(reference);
    if (token) tokens[accountId] = token;
  }
  return tokens;
}

export async function assertMetaAdsCredentialWorkspace(secrets: SecretResolver, referenceKey: string, workspaceId: string) {
  if (referenceKey !== META_ADS_REPORTING_TOKEN_REFERENCE) return;
  if (await secrets.resolve(META_ADS_REPORTING_WORKSPACE_REFERENCE) !== workspaceId) {
    throw new ApplicationError("A credencial de relatórios Meta não está vinculada a este workspace.", { code: "META_REPORTING_WORKSPACE_MISMATCH", statusCode: 403, expose: true });
  }
}

export async function resolveMetaAdsTokenReference(secrets: SecretResolver, workspaceId: string) {
  const reportingPresent = Boolean(await secrets.resolve(META_ADS_REPORTING_TOKEN_REFERENCE));
  const referenceKey = reportingPresent ? META_ADS_REPORTING_TOKEN_REFERENCE : META_ADS_ACCESS_TOKEN_REFERENCE;
  await assertMetaAdsCredentialWorkspace(secrets, referenceKey, workspaceId);
  return { referenceKey, present: reportingPresent || Boolean(await secrets.resolve(referenceKey)) };
}

export async function assertMetaAdsReportingSelection(secrets: SecretResolver, referenceKey: string, workspaceId: string, config: { businessId?: string | undefined; selectedAccountIds: string[] }) {
  await assertMetaAdsCredentialWorkspace(secrets, referenceKey, workspaceId);
  if (referenceKey !== META_ADS_REPORTING_TOKEN_REFERENCE) return;
  const businessId = await secrets.resolve(META_ADS_REPORTING_BUSINESS_REFERENCE);
  const allowed = [
    ...(await secrets.resolve(META_ADS_REPORTING_ACCOUNTS_REFERENCE) ?? "").split(",").map((id) => id.trim()).filter(Boolean),
    ...Object.keys(await resolveMetaAdsExtraAccountTokens(secrets)),
  ];
  const mismatch = !businessId
    ? "BUSINESS_MISSING"
    : businessId !== config.businessId
      ? "BUSINESS_MISMATCH"
      : !allowed.length
        ? "ACCOUNT_ALLOWLIST_MISSING"
        : !config.selectedAccountIds.length
          ? "ACCOUNT_SELECTION_MISSING"
          : config.selectedAccountIds.some((id) => !allowed.includes(id))
            ? "ACCOUNT_MISMATCH"
            : null;
  if (mismatch) throw new ApplicationError("A seleção de BM e conta não corresponde à autorização de relatórios deste workspace.", { code: `META_REPORTING_TARGET_${mismatch}`, statusCode: 403, expose: true });
}
