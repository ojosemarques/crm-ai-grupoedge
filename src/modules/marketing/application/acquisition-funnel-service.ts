import { loadLeadAdOrigins } from "@/modules/marketing/application/lead-ad-origin";
import type { Prisma, PrismaClient } from "@/generated/prisma/client";
import { resolveLeadFormCompletionTag } from "@/modules/leads/application/lead-form-completion-tag";
import { formCompletionTagNames } from "@/modules/marketing-forms/domain/form-completion-status";
import { PAYMENT_PROVIDER_KEY } from "@/modules/payments/domain/payment-contracts";
import { loadAcquisitionFormArrivals, loadLeadArrivalDates } from "./acquisition-form-arrivals";
import { summarizeAcquisitionFunnel, summarizeAcquisitionReceipts, type AcquisitionReceipt, type FunnelDimension, type FunnelLead } from "../domain/acquisition-funnel";

/** Called only after the media service authorizes access; no individual customer data leaves this boundary. */
export async function loadAcquisitionFunnel(database: PrismaClient, workspaceId: string, start: Date, end: Date, pipelineName?: string) {
  // Completion creates the lead and closes its partial atomically. Read one
  // snapshot so a concurrent completion cannot appear as two arrivals.
  return database.$transaction((tx) => loadAcquisitionFunnelSnapshot(tx, workspaceId, start, end, pipelineName), { isolationLevel: "RepeatableRead", maxWait: 10_000, timeout: 30_000 });
}

async function loadAcquisitionFunnelSnapshot(database: Prisma.TransactionClient, workspaceId: string, start: Date, end: Date, pipelineName?: string) {
  const formArrivals = await loadAcquisitionFormArrivals(database, workspaceId, start, end, pipelineName);
  const candidates = await database.lead.findMany({
    where: { workspaceId, deletedAt: null, id: { notIn: formArrivals.excludedLeadIds }, OR: [{ createdAt: { gte: start, lt: end } }, ...(formArrivals.promotedIncompleteLeadIds.length ? [{ id: { in: formArrivals.promotedIncompleteLeadIds } }] : []), ...(formArrivals.completedReceiptIds.length ? [{ submissions: { some: { workspaceId, marketingFormReceiptId: { in: formArrivals.completedReceiptIds } } } }] : [])], ...(pipelineName ? { pipeline: { name: pipelineName, deletedAt: null } } : {}) },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }], take: 10_001,
    select: {
      id: true,
      createdAt: true,
      submissions: { orderBy: [{ submittedAt: "asc" }, { id: "asc" }], take: 1, select: { marketingSessionId: true } },
      source: { select: { id: true, name: true } }, campaign: { select: { id: true, name: true } }, creative: { select: { id: true, name: true } },
      tags: { where: { removedAt: null, tag: { deletedAt: null } }, select: { tag: { select: { name: true } } } },
      meetings: { where: { deletedAt: null, createdAt: { lt: end } }, select: { status: true } },
      opportunities: { select: { id: true, amountCents: true, status: true, closedAt: true, deletedAt: true } },
    },
  });
  let truncated = candidates.length > 10_000 || formArrivals.truncated;
  if (candidates.length > 10_000) candidates.pop();
  const arrival = await loadLeadArrivalDates(database, workspaceId, candidates);
  truncated ||= arrival.truncated;
  const leads = candidates.filter((lead) => arrival.dates.get(lead.id)! >= start && arrival.dates.get(lead.id)! < end);
  const sessionOwners = new Map<string, string | null>();
  for (const lead of leads) {
    const sessionId = lead.submissions[0]?.marketingSessionId;
    if (sessionId) sessionOwners.set(sessionId, sessionOwners.has(sessionId) ? null : lead.id);
  }
  const sessionIds = [...sessionOwners].filter(([, owner]) => owner !== null).map(([sessionId]) => sessionId);
  const [touchpoints, assignedTags] = leads.length ? await Promise.all([database.marketingTouchpoint.findMany({
    where: { workspaceId, OR: [{ leadId: { in: leads.map((lead) => lead.id) } }, { sessionId: { in: sessionIds } }], attributionEligible: true, occurredAt: { lt: end } },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }],
    take: 50_001,
    select: { leadId: true, sessionId: true, utmCampaign: true, utmContent: true },
  }), database.commercialEntityTag.findMany({
    where: { workspaceId, entityType: "LEAD", entityId: { in: leads.map((lead) => lead.id) }, tag: { deletedAt: null } },
    select: { entityId: true, tag: { select: { name: true } } },
  })]) : [[], []];
  if (touchpoints.length > 50_000) { touchpoints.pop(); truncated = true; }
  const firstTouch = new Map<string, (typeof touchpoints)[number]>();
  for (const touchpoint of touchpoints) {
    const leadId = touchpoint.leadId ?? (touchpoint.sessionId ? sessionOwners.get(touchpoint.sessionId) : null);
    if (leadId && !firstTouch.has(leadId)) firstTouch.set(leadId, touchpoint);
  }
  const tagsByLead = new Map<string, string[]>();
  for (const assignment of assignedTags) tagsByLead.set(assignment.entityId, [...(tagsByLead.get(assignment.entityId) ?? []), assignment.tag.name]);
  // Map immutable IDs separately from touchpoints so one receipt is never
  // multiplied by the number of visits, proposals or attribution dimensions.
  const leadByOpportunity = new Map(leads.flatMap((lead) => lead.opportunities.map((opportunity) => [opportunity.id, lead.id] as const)));
  const contracts = leadByOpportunity.size ? await database.commercialContract.findMany({
    where: { workspaceId, opportunityId: { in: [...leadByOpportunity.keys()] } },
    select: { id: true, opportunityId: true },
  }) : [];
  const invoices = contracts.length ? await database.invoice.findMany({
    where: { workspaceId, contractId: { in: contracts.map((contract) => contract.id) } },
    select: { id: true, contractId: true, currency: true },
  }) : [];
  // Restrict cash events to invoices owned by this cohort before applying the
  // period cut. This keeps one acquisition request bounded to its own leads.
  const payments = invoices.length ? await database.payment.findMany({
    where: { workspaceId, invoiceId: { in: invoices.map((invoice) => invoice.id) }, providerKey: { not: PAYMENT_PROVIDER_KEY }, occurredAt: { lt: end }, OR: [{ occurredAt: { gte: start, lt: end } }, { reversedAt: { gte: start, lt: end } }] },
    orderBy: [{ occurredAt: "asc" }, { id: "asc" }], take: 50_001,
    select: { id: true, invoiceId: true, amountCents: true, currency: true, providerKey: true, status: true, occurredAt: true, reversedAt: true },
  }) : [];
  if (payments.length > 50_000) { payments.pop(); truncated = true; }
  const invoiceById = new Map(invoices.map((invoice) => [invoice.id, invoice]));
  const leadByContract = new Map(contracts.map((contract) => [contract.id, leadByOpportunity.get(contract.opportunityId)]));
  const paymentsByLead = new Map<string, AcquisitionReceipt[]>();
  for (const payment of payments) {
    const invoice = invoiceById.get(payment.invoiceId);
    const leadId = invoice && leadByContract.get(invoice.contractId);
    if (!invoice || !leadId) continue;
    const rows = paymentsByLead.get(leadId) ?? [];
    rows.push({ ...payment, amountCents: payment.amountCents.toString(), invoiceCurrency: invoice.currency });
    paymentsByLead.set(leadId, rows);
  }
  const adOrigins = await loadLeadAdOrigins(database, workspaceId, leads.map((lead) => lead.id));
  const cohort: FunnelLead[] = leads.map((lead) => ({
    ...lead,
    // The legacy campaign link wins when present; otherwise the Meta ad first touch identifies campaign and ad.
    campaign: lead.campaign ?? (adOrigins.get(lead.id)?.campaign ? { id: adOrigins.get(lead.id)!.campaign!.id, name: adOrigins.get(lead.id)!.campaign!.name } : null),
    creative: lead.creative ?? (adOrigins.get(lead.id)?.ad ? { id: adOrigins.get(lead.id)!.ad!.id, name: adOrigins.get(lead.id)!.ad!.name } : null),
    utmCampaign: firstTouch.get(lead.id)?.utmCampaign ?? null, utmContent: firstTouch.get(lead.id)?.utmContent ?? null,
    tags: [...lead.tags.map(({ tag }) => tag.name), ...(tagsByLead.get(lead.id) ?? [])], wins: lead.opportunities.filter((sale) => !sale.deletedAt && sale.status === "WON" && sale.closedAt && sale.closedAt < end).map((sale) => ({ amountCents: Number(sale.amountCents) })),
    receipts: summarizeAcquisitionReceipts(paymentsByLead.get(lead.id) ?? [], start, end),
  }));
  const incomplete = formArrivals.incomplete.slice(0, Math.max(10_000 - cohort.length, 0));
  if (incomplete.length < formArrivals.incomplete.length) truncated = true;
  cohort.push(...incomplete);
  const promotedIncompleteIds = new Set(formArrivals.promotedIncompleteLeadIds);
  const crmLeads = { total: leads.length, complete: 0, incomplete: 0, unclassified: 0 };
  for (const lead of leads) {
    const completion = resolveLeadFormCompletionTag(lead.tags);
    if (completion === formCompletionTagNames.COMPLETED) crmLeads.complete++;
    else if (completion === formCompletionTagNames.PARTIAL || promotedIncompleteIds.has(lead.id)) crmLeads.incomplete++;
    else crmLeads.unclassified++;
  }
  const dimensions: FunnelDimension[] = ["source", "campaign", "creative", "utmCampaign", "utmContent"];
  return {
    cohortSize: cohort.length,
    crmLeads,
    registeredLeadCount: crmLeads.total - crmLeads.incomplete,
    incompleteCount: incomplete.length + crmLeads.incomplete,
    truncated,
    excludedReceiptCount: cohort.reduce((sum, lead) => sum + (lead.receipts?.excludedCount ?? 0), 0),
    receiptCurrency: "BRL" as const,
    byDimension: Object.fromEntries(dimensions.map((dimension) => [dimension, summarizeAcquisitionFunnel(cohort, dimension)])) as Record<FunnelDimension, ReturnType<typeof summarizeAcquisitionFunnel>>,
    method: "Leads recebidos no período, incluindo respostas incompletas salvas. A primeira resposta define a chegada quando anterior ao cadastro; concluir o formulário substitui a resposta parcial sem duplicar a entrada. Origem inicial e primeira UTM elegível; incompletos usam a origem configurada e as UTMs salvas. Agendamentos registrados até o fim e vendas fechadas até o fim do período. Status e tags refletem o cadastro atual. Agendados inclui cancelamentos; etapas contam entradas únicas e podem se sobrepor.",
    receiptMethod: "Recebimentos em BRL confirmados para cobranças dos leads desta coorte, pela data do pagamento; estornos pela data da reversão. Recebido líquido = recebido bruto − estornos do período. Cada pagamento é contado uma vez por dimensão, inclusive em Não identificado quando não há atribuição. Exclui simulações, entradas financeiras avulsas e clientes de coortes anteriores; não representa todo o caixa da empresa. Vendas contratadas e recebimentos são medidas diferentes.",
    classification: "Tier 1, Tier 2, Tier 3 e Representante usam tags explícitas. Sem tag de tier ou com tiers conflitantes: não classificado.",
  };
}
