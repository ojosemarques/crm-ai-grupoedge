import type { PrismaClient } from "@/generated/prisma/client";

type Entity = Readonly<{ id: string; key: string; name: string }>;
export type LeadAdOrigin = Readonly<{
  status: string;
  evidence: string;
  platform: string | null;
  formKey: string | null;
  campaign: Entity | null;
  adGroup: Entity | null;
  ad: Entity | null;
  accountId: string | null;
  campaignKey: string | null;
  adSetKey: string | null;
  adKey: string | null;
}>;

/**
 * Resolves the first-touch ad origin of each lead to the Meta media synced in
 * the CRM. Matching is by Meta ID only; names are never used to guess an ad.
 */
export async function loadLeadAdOrigins(database: Pick<PrismaClient, "leadAdAttribution" | "marketingAd" | "marketingAdGroup" | "marketingCampaign">, workspaceId: string, leadIds: readonly string[]) {
  const origins = new Map<string, LeadAdOrigin>();
  if (!leadIds.length) return origins;
  const rows = await database.leadAdAttribution.findMany({
    where: { workspaceId, leadId: { in: [...new Set(leadIds)] } },
    select: { leadId: true, status: true, evidence: true, platform: true, formKey: true, campaignKey: true, adSetKey: true, adKey: true },
  });
  const keys = (field: "adKey" | "adSetKey" | "campaignKey") => [...new Set(rows.flatMap((row) => row[field] ? [row[field]!] : []))];
  // The media hierarchy is linked by foreign keys only, so each level is read separately.
  const ads = keys("adKey").length ? await database.marketingAd.findMany({ where: { workspaceId, key: { in: keys("adKey") }, deletedAt: null }, select: { id: true, key: true, name: true, adGroupId: true } }) : [];
  const adGroups = await database.marketingAdGroup.findMany({
    where: { workspaceId, deletedAt: null, OR: [{ id: { in: ads.map((ad) => ad.adGroupId) } }, { key: { in: keys("adSetKey") } }] },
    select: { id: true, key: true, name: true, campaignId: true },
  });
  const campaigns = await database.marketingCampaign.findMany({
    where: { workspaceId, deletedAt: null, OR: [{ id: { in: adGroups.map((group) => group.campaignId) } }, { key: { in: keys("campaignKey") } }] },
    select: { id: true, key: true, name: true, adAccountId: true },
  });
  const adByKey = new Map(ads.map((ad) => [ad.key, ad]));
  const adGroupById = new Map(adGroups.map((group) => [group.id, group]));
  const adGroupByKey = new Map(adGroups.map((group) => [group.key, group]));
  const campaignById = new Map(campaigns.map((campaign) => [campaign.id, campaign]));
  const campaignByKey = new Map(campaigns.map((campaign) => [campaign.key, campaign]));
  const entity = (value: { id: string; key: string; name: string } | null | undefined): Entity | null => value ? { id: value.id, key: value.key, name: value.name } : null;
  for (const row of rows) {
    const ad = row.adKey ? adByKey.get(row.adKey) : undefined;
    const adGroup = ad ? adGroupById.get(ad.adGroupId) : row.adSetKey ? adGroupByKey.get(row.adSetKey) : undefined;
    const campaign = adGroup ? campaignById.get(adGroup.campaignId) : row.campaignKey ? campaignByKey.get(row.campaignKey) : undefined;
    origins.set(row.leadId, {
      status: row.status, evidence: row.evidence, platform: row.platform, formKey: row.formKey,
      campaign: entity(campaign), adGroup: entity(adGroup), ad: entity(ad), accountId: campaign?.adAccountId ?? null,
      campaignKey: campaign?.key ?? row.campaignKey, adSetKey: adGroup?.key ?? row.adSetKey, adKey: ad?.key ?? row.adKey,
    });
  }
  return origins;
}
