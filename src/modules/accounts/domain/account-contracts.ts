export type AccountListItem = Readonly<{
  id: string;
  name: string;
  legalName: string | null;
  segment: string;
  size: string;
  status: string;
  quality: string;
  peopleCount: number;
  openOpportunities: number;
  revision: number;
}>;

export type AccountDetail = Readonly<{
  id: string;
  name: string;
  legalName: string | null;
  originalDocument: string | null;
  originalDomain: string | null;
  segment: string;
  size: string;
  status: string;
  quality: string;
  revision: number;
  parent: Readonly<{ id: string; name: string }> | null;
  people: readonly Readonly<{
    roleId: string;
    contactId: string;
    name: string;
    roleType: string;
    roleTitle: string | null;
    influence: string;
    authority: string;
    validFrom: string;
  }>[];
  opportunities: readonly Readonly<{ id: string; name: string; status: string; amountCents: string }>[];
  committees: readonly Readonly<{
    id: string;
    opportunityId: string;
    name: string;
    status: string;
    members: number;
  }>[];
  ownership: readonly Readonly<{ id: string; function: string; responsible: string; validFrom: string }>[];
  leads: readonly Readonly<{ id: string; name: string; status: string; priority: string; href: string }> [];
  conversations: readonly Readonly<{ id: string; channel: string; status: string; subject: string | null; href: string }> [];
  contracts: readonly Readonly<{ id: string; number: string; status: string; acceptedAt: string | null }> [];
  subscriptions: readonly Readonly<{ id: string; number: string; status: string; mrrCents: string }> [];
  invoices: readonly Readonly<{ id: string; number: string; status: string; totalCents: string; dueAt: string }> [];
  /** Pós-venda no Relacionamento Clientes (null sem linha no quadro ou sem relationship.read para ela). */
  relationship: Readonly<{ id: string; phase: string; step: string | null; owner: string | null; health: string; nextAction: string | null; nextActionAt: string | null; integrationAt: string | null; integratedAt: string | null; renewalAt: string | null; openDemands: number; waitingOnClient: number; overdue: number; href: string }> | null;
  /** Demandas e pedidos ao cliente abertos no Relacionamento. */
  relationshipItems: readonly Readonly<{ id: string; kind: string; title: string; status: string; priority: string | null; dueAt: string | null; href: string }>[];
  timeline: readonly Readonly<{ id: string; type: string; title: string; occurredAt: string; provenance: string; href: string | null }> [];
  timelinePage: number;
  timelinePageSize: number;
  hasMoreTimeline: boolean;
}>;
