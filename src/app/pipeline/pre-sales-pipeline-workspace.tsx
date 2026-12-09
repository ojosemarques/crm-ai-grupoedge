"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, type UIEvent, useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";

import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import styles from "./pipeline-workspace.module.css";
import { DataTableShell } from "@/components/ui/surface";
import { AccessibleDialog } from "@/components/ui/accessible-dialog";
import { InstantPipelineFilterForm } from "@/components/pipelines/instant-pipeline-filter-form";
import { useTouchPipelineControls } from "@/components/pipelines/use-touch-pipeline-controls";
import { LeadFormResponseDetails } from "@/components/leads/lead-form-response-details";
import { LeadDealDialog, LeadDealFields, readLeadDealForm, type LeadDealPayload } from "@/components/pipelines/lead-deal-dialog";
import type { LeadCardOperations } from "@/modules/leads/domain/lead-card-contracts";
import type {
  LeadPipelineCard,
  LeadPipelineState,
  LeadPipelineStageColumn,
  LeadPipelineStagePage,
  PreSalesPipelineScreen,
  StageTransitionOption,
} from "@/modules/pipelines/domain/pre-sales-pipeline-contracts";
import { movePipelineCard } from "@/modules/pipelines/domain/pipeline-optimistic";

function formatDate(value: string | null, timeZone: string) {
  if (!value) return "Ausente";
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone,
  }).format(new Date(value));
}

async function responseResult<T>(response: Response): Promise<T> {
  const body = (await response.json().catch(() => ({}))) as { error?: { message?: string }; result?: unknown };
  if (!response.ok) throw new Error(body.error?.message ?? "Não foi possível alterar a etapa.");
  return body.result as T;
}

function dealMoney(cents: string) {
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }).format(Number(cents) / 100);
}

function allCards(stages: readonly LeadPipelineStageColumn[]) {
  return stages.flatMap((stage) => stage.leads);
}

type LeadEntryOptions = Readonly<{
  sources: readonly Readonly<{ key: string; name: string }>[];
  priorityBands: readonly Readonly<{ code: "P1" | "P2" | "P3"; name: string }>[];
}>;

async function fetchLeadEntryOptions(): Promise<LeadEntryOptions> {
  const response = await fetch("/api/leads/entry-options", { cache: "no-store" });
  const body = (await response.json().catch(() => ({}))) as {
    options?: LeadEntryOptions;
    error?: { message?: string };
  };
  if (!response.ok || !body.options) {
    throw new Error(body.error?.message ?? "Não foi possível carregar as opções do cadastro.");
  }
  return body.options;
}

const quickInputClass = "mt-1 w-full rounded-md border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";
const boardEdgeScrollZone = 80;
const boardEdgeScrollStep = 32;
const stagePageBatchSize = 50;
const stageAutoLoadThreshold = 240;

function optionalFormValue(form: FormData, name: string): string | undefined {
  const value = String(form.get(name) ?? "").trim();
  return value || undefined;
}

function QuickLeadDialog({
  pipelineId,
  pipelineName,
  loadOptions,
  onDismiss,
  onCreated,
}: Readonly<{
  pipelineId: string;
  pipelineName: string;
  loadOptions: () => Promise<LeadEntryOptions>;
  onDismiss: () => void;
  onCreated: (message: string) => void;
}>) {
  const [options, setOptions] = useState<LeadEntryOptions | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let active = true;
    void loadOptions()
      .then((value) => {
        if (active) setOptions(value);
      })
      .catch((cause: unknown) => {
        if (active) {
          setError(cause instanceof Error ? cause.message : "Não foi possível carregar as opções do cadastro.");
        }
      });
    return () => { active = false; };
  }, [loadOptions]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/leads/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idempotencyKey,
          pipelineId,
          lead: {
            fullName: optionalFormValue(form, "fullName"),
            phone: optionalFormValue(form, "phone"),
            email: optionalFormValue(form, "email"),
            jobTitle: optionalFormValue(form, "jobTitle"),
            organizationName: optionalFormValue(form, "organizationName"),
            city: optionalFormValue(form, "city"),
            stateCode: optionalFormValue(form, "stateCode"),
            interestSummary: optionalFormValue(form, "interestSummary"),
            budgetBrl: optionalFormValue(form, "budgetBrl"),
            sourceKey: optionalFormValue(form, "sourceKey"),
            priorityBandCode: optionalFormValue(form, "priorityBandCode") ?? "P3",
          },
        }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        result?: { outcome?: "CREATED" | "ATTACHED"; issues?: readonly { message?: string }[] };
        error?: { message?: string };
      };
      if (!response.ok) {
        const issues = body.result?.issues?.flatMap((issue) => issue.message ? [issue.message] : []).join(" ");
        throw new Error(issues || body.error?.message || "Não foi possível cadastrar o lead.");
      }
      onCreated(body.result?.outcome === "ATTACHED"
        ? "O contato já existia e foi atualizado no CRM."
        : `Lead criado no pipeline ${pipelineName}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Não foi possível cadastrar o lead.");
    } finally {
      setPending(false);
    }
  }

  return (
    <AccessibleDialog busy={pending} labelledBy="quick-lead-title" onDismiss={onDismiss} className="max-h-[90vh] max-w-2xl overflow-y-auto">
      <form className="grid gap-4" onSubmit={submit}>
        <header>
          <h2 id="quick-lead-title">Adicionar lead</h2>
          <p className="mt-1 text-sm text-muted-foreground">O lead entrará na primeira etapa do pipeline <strong>{pipelineName}</strong>.</p>
        </header>
        {error ? <p className="rounded-md border border-red-300 bg-red-50 p-3 text-sm text-red-900" role="alert">{error}</p> : null}
        {!options && !error ? <p className="py-6 text-center text-sm text-muted-foreground" role="status">Carregando opções…</p> : null}
        {options ? <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-sm font-medium">Nome<input autoComplete="name" className={quickInputClass} name="fullName" required /></label>
          <label className="text-sm font-medium">Telefone<input autoComplete="tel" className={quickInputClass} name="phone" placeholder="(11) 98765-4321" required /></label>
          <label className="text-sm font-medium">E-mail<input autoComplete="email" className={quickInputClass} name="email" type="email" /></label>
          <label className="text-sm font-medium">Cargo ou atuação<input className={quickInputClass} name="jobTitle" /></label>
          <label className="text-sm font-medium">Partido, mandato ou equipe<input autoComplete="organization" className={quickInputClass} name="organizationName" /></label>
          <label className="text-sm font-medium">Orçamento (R$)<input className={quickInputClass} inputMode="decimal" name="budgetBrl" placeholder="6500,00" /></label>
          <label className="text-sm font-medium">Cidade<input autoComplete="address-level2" className={quickInputClass} name="city" /></label>
          <label className="text-sm font-medium">UF<input autoComplete="address-level1" className={quickInputClass} maxLength={2} name="stateCode" /></label>
          <label className="text-sm font-medium">Origem (opcional)<select className={quickInputClass} defaultValue="" name="sourceKey"><option value="">Não informar</option>{options.sources.map((source) => <option key={source.key} value={source.key}>{source.name}</option>)}</select></label>
          <label className="text-sm font-medium">Prioridade<select className={quickInputClass} defaultValue="P3" name="priorityBandCode">{options.priorityBands.map((band) => <option key={band.code} value={band.code}>{band.name}</option>)}</select></label>
          <label className="text-sm font-medium sm:col-span-2">Dor ou interesse<textarea className={`${quickInputClass} min-h-24 py-2`} name="interestSummary" /></label>
        </div> : null}
        <div className="flex justify-end gap-2">
          <Button disabled={pending} onClick={onDismiss} type="button" variant="secondary">Cancelar</Button>
          <Button disabled={pending || !options} type="submit"><Icon name="mais" size={14} />{pending ? "Cadastrando…" : "Adicionar lead"}</Button>
        </div>
      </form>
    </AccessibleDialog>
  );
}

function ArrivalFilter({ filters, today }: Readonly<{ filters: PreSalesPipelineScreen["filters"]; today: string }>) {
  const [preset, setPreset] = useState(filters.arrivalPreset);
  const [from, setFrom] = useState(filters.arrivalFrom || today);
  const [to, setTo] = useState(filters.arrivalTo || today);
  return <>
    <label className={styles.filter}>Chegada dos leads<select aria-label="Chegada dos leads" name="arrivalPreset" value={preset} onChange={(event) => {
      const value = event.target.value as typeof preset;
      setPreset(value);
      if (value === "CUSTOM") event.stopPropagation();
    }}><option value="ALL">Todos</option><option value="TODAY">Hoje</option><option value="WEEK">Esta semana</option><option value="CUSTOM">Personalizado</option></select></label>
    {preset === "CUSTOM" ? <>
      <label className={styles.filter}>De<input aria-label="Chegada a partir de" name="arrivalFrom" type="date" required max={to} value={from} onChange={(event) => { event.stopPropagation(); setFrom(event.target.value); }} /></label>
      <label className={styles.filter}>Até<input aria-label="Chegada até" name="arrivalTo" type="date" required min={from} value={to} onChange={(event) => { event.stopPropagation(); setTo(event.target.value); }} /></label>
      <Button size="sm" type="submit">Aplicar período</Button>
    </> : <><input name="arrivalFrom" type="hidden" value="" /><input name="arrivalTo" type="hidden" value="" /></>}
  </>;
}

export function PreSalesPipelineWorkspace({
  screen,
  initialView,
  basePath = "/pipeline",
  fixedQuery,
  showGenderFilter = false,
  showPhoneTypeFilter = false,
  showStateFilter = false,
  showArrivalFilter = false,
  showSubmissionDetails = false,
}: Readonly<{
  screen: PreSalesPipelineScreen;
  initialView: "board" | "list";
  basePath?: string;
  fixedQuery?: Readonly<Record<string, string>>;
  showGenderFilter?: boolean;
  showPhoneTypeFilter?: boolean;
  showStateFilter?: boolean;
  showArrivalFilter?: boolean;
  showSubmissionDetails?: boolean;
}>) {
  const router = useRouter();
  const [stages, setStages] = useState<readonly LeadPipelineStageColumn[]>(screen.stages);
  const [screenVersion, setScreenVersion] = useState(screen.generatedAt);
  const [view, setView] = useState(initialView);
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [selectedLeadState, setSelectedLeadState] = useState<LeadPipelineState | null>(null);
  const [selectedLeadOperations, setSelectedLeadOperations] = useState<LeadCardOperations | null>(null);
  const [requestedStageId, setRequestedStageId] = useState<string>("");
  const [dealRequest, setDealRequest] = useState<Readonly<{ lead: LeadPipelineCard; state: LeadPipelineState; option: StageTransitionOption }> | null>(null);
  const [drawerNow] = useState(() => new Date());
  const [draggedLeadId, setDraggedLeadId] = useState<string | null>(null);
  const [dropStageId, setDropStageId] = useState<string | null>(null);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [loadingStageId, setLoadingStageId] = useState<string | null>(null);
  const loadingStageIdRef = useRef<string | null>(null);
  const currentFilters = useRef(screen.filters);
  useEffect(() => { currentFilters.current = screen.filters; }, [screen.filters]);
  const [notice, setNotice] = useState<Readonly<{ kind: "success" | "error"; message: string }> | null>(null);
  const [, startRefresh] = useTransition();
  const entryOptionsRequest = useRef<Promise<LeadEntryOptions> | null>(null);
  const leadStateRequests = useRef(new Map<string, Readonly<{ expiresAt: number; request: Promise<LeadPipelineState> }>>());
  const touchControls = useTouchPipelineControls();
  const cards = useMemo(() => allCards(stages), [stages]);
  const selectedLead = cards.find((lead) => lead.id === selectedLeadId) ?? null;
  const visibleStages = screen.filters.stageCode === "ALL"
    ? stages
    : stages.filter((stage) => stage.code === screen.filters.stageCode);

  if (screenVersion !== screen.generatedAt) {
    setScreenVersion(screen.generatedAt);
    setStages(screen.stages);
  }

  async function loadMore(stage: LeadPipelineStageColumn) {
    if (loadingStageIdRef.current !== null || stage.leads.length >= stage.count) return;
    loadingStageIdRef.current = stage.id;
    setLoadingStageId(stage.id);
    setNotice(null);
    const requestedFilters = screen.filters;
    try {
      const query = new URLSearchParams({
        pipelineId: screen.pipelineId,
        q: screen.filters.q,
        responsible: screen.filters.responsible,
        priority: screen.filters.priority,
        stageCode: screen.filters.stageCode,
        phoneType: screen.filters.phoneType,
        gender: screen.filters.gender,
        stateCode: screen.filters.stateCode,
        quizId: screen.filters.quizId ?? "ALL",
        arrivalPreset: screen.filters.arrivalPreset,
        arrivalFrom: screen.filters.arrivalFrom,
        arrivalTo: screen.filters.arrivalTo,
        offset: String(stage.leads.length),
        limit: String(stagePageBatchSize),
      });
      const response = await fetch(`/api/pipeline-stages/${stage.id}?${query.toString()}`, { cache: "no-store" });
      const page = await responseResult<LeadPipelineStagePage>(response);
      if (currentFilters.current !== requestedFilters) return;
      setStages((current) => current.map((item) => item.id === stage.id ? {
        ...item,
        leads: [...item.leads, ...page.leads.filter((lead) => !item.leads.some((existing) => existing.id === lead.id))],
        displayedCount: Math.min(page.total, item.leads.length + page.leads.length),
      } : item));
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Não foi possível carregar mais cards." });
    } finally {
      loadingStageIdRef.current = null;
      setLoadingStageId(null);
    }
  }

  function handleStageScroll(event: UIEvent<HTMLDivElement>, stage: LeadPipelineStageColumn) {
    const container = event.currentTarget;
    sessionStorage.setItem(columnScrollKey(stage.id), String(container.scrollTop));
    const remaining = container.scrollHeight - container.scrollTop - container.clientHeight;
    if (remaining <= stageAutoLoadThreshold && stage.leads.length < stage.count) void loadMore(stage);
  }

  function columnScrollKey(stageId: string) {
    return `pipeline-scroll:${screen.pipelineId}:${screen.filters.q}:${screen.filters.responsible}:${screen.filters.priority}:${screen.filters.stageCode}:${screen.filters.phoneType}:${screen.filters.gender}:${screen.filters.stateCode}:${screen.filters.quizId ?? "ALL"}:${screen.filters.arrivalPreset}:${screen.filters.arrivalFrom}:${screen.filters.arrivalTo}:${stageId}`;
  }

  const loadEntryOptions = useCallback(() => {
    if (entryOptionsRequest.current) return entryOptionsRequest.current;
    const request = fetchLeadEntryOptions();
    entryOptionsRequest.current = request;
    void request.catch(() => {
      if (entryOptionsRequest.current === request) entryOptionsRequest.current = null;
    });
    return request;
  }, []);

  function leadCardHref(lead: LeadPipelineCard, anchor?: string) {
    return `/leads/${lead.id}/historico${anchor ? `#${anchor}` : ""}`;
  }

  function prefetchLeadCard(lead: LeadPipelineCard) {
    router.prefetch(leadCardHref(lead));
  }

  const getLeadState = useCallback((leadId: string) => {
    const cached = leadStateRequests.current.get(leadId);
    if (cached && cached.expiresAt > Date.now()) return cached.request;
    const request = fetch(`/api/leads/${leadId}/stage`, { cache: "no-store" })
      .then((response) => responseResult<LeadPipelineState>(response));
    const record = { expiresAt: Date.now() + 10_000, request };
    leadStateRequests.current.set(leadId, record);
    void request.catch(() => {
      if (leadStateRequests.current.get(leadId) === record) leadStateRequests.current.delete(leadId);
    });
    return request;
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadEntryOptions().catch(() => undefined); }, 150);
    return () => window.clearTimeout(timer);
  }, [loadEntryOptions]);

  function prefetchLeadState(lead: LeadPipelineCard) {
    void getLeadState(lead.id).catch(() => undefined);
  }

  function openLeadCard(lead: LeadPipelineCard, anchor?: string) {
    router.push(leadCardHref(lead, anchor));
  }

  async function transition(
    lead: LeadPipelineCard,
    state: LeadPipelineState,
    option: StageTransitionOption,
    data: Readonly<{
      reason: string;
      managerCorrection: boolean;
      confirmed: boolean;
      disqualificationReasonId?: string | null;
      origin: "PIPELINE_BOARD" | "PIPELINE_LIST";
      deal?: LeadDealPayload;
    }>,
  ): Promise<string | null> {
    const previousStages = stages;
    setStages(movePipelineCard(stages, lead, state.currentStageId, option.stageId, option.name));
    setPending(true);
    setNotice(null);
    try {
      const response = await fetch(`/api/leads/${lead.id}/stage`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetStageId: option.stageId,
          expectedUpdatedAt: state.updatedAt,
          ...data,
        }),
      });
      await responseResult(response);
      leadStateRequests.current.delete(lead.id);
      setNotice({ kind: "success", message: `${lead.fullName} foi movido para ${option.name}.` });
      setSelectedLeadId(null);
      setSelectedLeadState(null);
      setSelectedLeadOperations(null);
      setRequestedStageId("");
      setDealRequest(null);
      if (data.deal) startRefresh(() => router.refresh());
      return null;
    } catch (error) {
      setStages(previousStages);
      const message = error instanceof Error ? error.message : "Falha inesperada.";
      setNotice({ kind: "error", message });
      return message;
    } finally {
      setPending(false);
    }
  }

  async function submitTransition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selectedLead || !selectedLeadState) return;
    const form = new FormData(event.currentTarget);
    const managerCorrection = form.get("managerCorrection") === "on";
    const option = selectedLeadState.transitions.find((item) => item.stageId === form.get("targetStageId"));
    if (!option) return;
    const deal = option.requiresDealDetails ? readLeadDealForm(form) : undefined;
    if (typeof deal === "string") {
      setNotice({ kind: "error", message: deal });
      return;
    }
    await transition(selectedLead, selectedLeadState, option, {
      ...(deal ? { deal } : {}),
      reason: String(form.get("reason") ?? ""),
      managerCorrection,
      confirmed: form.get("confirmed") === "on",
      disqualificationReasonId: String(form.get("disqualificationReasonId") ?? "") || null,
      origin: view === "board" ? "PIPELINE_BOARD" : "PIPELINE_LIST",
    });
  }

  function startDrag(event: React.DragEvent<HTMLElement>, lead: LeadPipelineCard) {
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-politizai-lead", lead.id);
    event.dataTransfer.setData("text/plain", lead.id);
    setDraggedLeadId(lead.id);
    prefetchLeadState(lead);
  }

  function autoScrollBoard(event: React.DragEvent<HTMLElement>) {
    const board = event.currentTarget;
    const bounds = board.getBoundingClientRect();

    if (event.clientX <= bounds.left + boardEdgeScrollZone) {
      board.scrollLeft -= boardEdgeScrollStep;
    } else if (event.clientX >= bounds.right - boardEdgeScrollZone) {
      board.scrollLeft += boardEdgeScrollStep;
    }
  }

  async function loadLeadState(lead: LeadPipelineCard): Promise<LeadPipelineState | null> {
    setPending(true);
    setNotice(null);
    try {
      return await getLeadState(lead.id);
    } catch (error) {
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Falha inesperada." });
      return null;
    } finally {
      setPending(false);
    }
  }

  async function openTransition(lead: LeadPipelineCard) {
    setSelectedLeadId(lead.id);
    setSelectedLeadState(null);
    setSelectedLeadOperations(null);
    setRequestedStageId("");
    setPending(true);
    setNotice(null);
    try {
      const [state, operationsResponse] = await Promise.all([
        getLeadState(lead.id),
        fetch(`/api/leads/${lead.id}/operations?pageSize=8`, { cache: "no-store" }),
      ]);
      const operations = await responseResult<LeadCardOperations>(operationsResponse);
      setSelectedLeadState(state);
      setSelectedLeadOperations(operations);
    } catch (error) {
      setSelectedLeadId(null);
      setNotice({ kind: "error", message: error instanceof Error ? error.message : "Falha inesperada." });
    } finally {
      setPending(false);
    }
  }

  function closeLeadDrawer() {
    setSelectedLeadId(null);
    setSelectedLeadState(null);
    setSelectedLeadOperations(null);
    setRequestedStageId("");
  }

  async function dropOnStage(event: React.DragEvent<HTMLElement>, stage: LeadPipelineStageColumn) {
    event.preventDefault();
    setDropStageId(null);
    setDraggedLeadId(null);
    const leadId = event.dataTransfer.getData("application/x-politizai-lead") || event.dataTransfer.getData("text/plain") || draggedLeadId;
    const lead = cards.find((item) => item.id === leadId);
    if (!lead) return;
    const state = await loadLeadState(lead);
    const option = state?.transitions.find((item) => item.stageId === stage.id);
    if (!state) return;
    if (state.currentStageId === stage.id) {
      setNotice({ kind: "error", message: `${lead.fullName} já está em ${stage.name}.` });
      return;
    }
    if (!option) {
      setNotice({ kind: "error", message: "Esta etapa não está disponível para o lead selecionado." });
      return;
    }
    if (option.allowed && option.requiresDealDetails) {
      setDealRequest({ lead, state, option });
      return;
    }
    if (!option.allowed || option.requiresConfirmation || option.requiresDisqualificationReason) {
      await openTransition(lead);
      setRequestedStageId(stage.id);
      setNotice({
        kind: option.blockReason ? "error" : "success",
        message: option.blockReason ?? "Complete os dados obrigatórios para concluir a movimentação.",
      });
      return;
    }
    await transition(lead, state, option, {
      reason: `Movido pelo pipeline ${screen.pipelineName}.`,
      managerCorrection: false,
      confirmed: false,
      origin: "PIPELINE_BOARD",
    });
  }

  return (
    <div className={styles.workspace}>
      <InstantPipelineFilterForm
        action={basePath}
        className={styles.filters}
        syncKey={`${screen.pipelineId}:${screen.filters.q}:${screen.filters.responsible}:${screen.filters.priority}:${screen.filters.stageCode}:${screen.filters.phoneType}:${screen.filters.gender}:${screen.filters.stateCode}:${screen.filters.quizId ?? "ALL"}:${screen.filters.arrivalPreset}:${screen.filters.arrivalFrom}:${screen.filters.arrivalTo}`}
      >
        {Object.entries(fixedQuery ?? {}).map(([name, value]) => <input key={name} name={name} type="hidden" value={value} />)}
        <input name="pipelineId" type="hidden" value={screen.pipelineId} />
        {showArrivalFilter ? <ArrivalFilter key={`${screen.filters.arrivalPreset}:${screen.filters.arrivalFrom}:${screen.filters.arrivalTo}`} filters={screen.filters} today={new Intl.DateTimeFormat("en-CA", { timeZone: screen.timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(screen.generatedAt))} /> : null}
        <label className={styles.search}><span className="sr-only">Pesquisar negócios por nome ou telefone</span><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4 4" /></svg><input defaultValue={screen.filters.q} name="q" placeholder="Nome ou telefone..." type="search" /></label>
        <label className={styles.filter}>Dono do negócio<select aria-label="Dono do negócio" defaultValue={screen.filters.responsible} name="responsible"><option value="">Todos</option>{screen.responsibleOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</select></label>
        <label className={styles.filter}>Prioridade<select aria-label="Prioridade" defaultValue={screen.filters.priority} name="priority"><option value="ALL">Todas</option><option value="P1">P1</option><option value="P2">P2</option><option value="P3">P3</option></select></label>
        {showPhoneTypeFilter ? <label className={styles.filter}>Tipo de número<select aria-label="Tipo de número" defaultValue={screen.filters.phoneType} name="phoneType"><option value="ALL">Todos</option><option value="FIXED">Número fixo</option><option value="WHATSAPP">Número WhatsApp</option></select></label> : null}
        {showGenderFilter ? <label className={styles.filter}>Gênero<select aria-label="Gênero" defaultValue={screen.filters.gender} name="gender"><option value="ALL">Todos</option><option value="MALE">Homens</option><option value="FEMALE">Mulheres</option></select></label> : null}
        {showSubmissionDetails ? <label className={styles.filter}>Quiz<select aria-label="Quiz" defaultValue={screen.filters.quizId ?? "ALL"} name="quizId"><option value="ALL">Todos</option><option value="chatmandato">ChatMandato</option><option value="quizmandato">QuizMandato</option></select></label> : null}
        {showStateFilter ? <label className={styles.filter}>UF<select aria-label="UF" defaultValue={screen.filters.stateCode} name="stateCode"><option value="">Todas</option>{screen.stateOptions.map((stateCode) => <option key={stateCode} value={stateCode}>{stateCode}</option>)}</select></label> : null}
        <label className={styles.filter}>Etapa<select aria-label="Etapa" defaultValue={screen.filters.stageCode} name="stageCode"><option value="ALL">Todas as etapas</option>{screen.stages.map((stage) => <option key={stage.id} value={stage.code}>{stage.name} ({stage.count})</option>)}</select></label>
        {!fixedQuery?.view ? <input name="view" type="hidden" value={view} /> : null}
        {screen.canWrite ? <Button onFocus={() => { void loadEntryOptions().catch(() => undefined); }} onMouseEnter={() => { void loadEntryOptions().catch(() => undefined); }} onTouchStart={() => { void loadEntryOptions().catch(() => undefined); }} onClick={() => setQuickCreateOpen(true)} size="sm" type="button"><Icon name="mais" size={14} />Adicionar</Button> : null}
        <Link className={styles.clear} href={basePath}>Limpar filtros</Link>
      </InstantPipelineFilterForm>
      <div className={styles.boardToolbar}>
        <p><strong>{visibleStages.reduce((total, stage) => total + stage.count, 0)}</strong> negócios no pipeline <span className={styles.pipelineName}>{screen.pipelineName}</span></p>
        <div className={styles.tools}>
          <div aria-label="Alternar visualização" className={styles.viewSwitch}>
            <button aria-pressed={view === "board"} onClick={() => setView("board")} type="button"><Icon name="dashboard" size={14} />Quadro</button>
            <button aria-pressed={view === "list"} onClick={() => setView("list")} type="button"><Icon name="auditoria" size={14} />Lista</button>
          </div>
          <button aria-label="Atualizar pipeline" className={styles.iconButton} onClick={() => router.refresh()} title="Atualizar" type="button"><svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="1.7"><path d="M20 7v5h-5M4 17v-5h5" /><path d="M6 7a7 7 0 0 1 12-1l2 3M4 15l2 3a7 7 0 0 0 12-1" /></svg></button>
          <Link aria-label="Abrir lista de leads" className={styles.iconButton} href="/leads" title="Lista completa"><Icon name="leads" size={16} /></Link>
        </div>
      </div>

      {notice ? <p className="feedback-banner rounded-md border p-3 text-sm" data-tone={notice.kind === "error" ? "danger" : "success"} role={notice.kind === "error" ? "alert" : "status"}>{notice.message}</p> : null}

      {view === "board" ? (
        <section aria-label="Quadro do pipeline" className={styles.board} data-dragging={draggedLeadId ? true : undefined} onDragOver={autoScrollBoard}>
          {visibleStages.map((stage) => (
            <section
              aria-label={`Etapa ${stage.name}`}
              className={styles.lane}
              data-drop-active={dropStageId === stage.id || undefined}
              key={stage.id}
              onDragEnter={() => setDropStageId(stage.id)}
              onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropStageId(null); }}
              onDragOver={(event) => { event.preventDefault(); event.dataTransfer.dropEffect = "move"; }}
              onDrop={(event) => void dropOnStage(event, stage)}
            >
              <header className={styles.laneHeader}><div><h2>{stage.name}</h2><span>{stage.health.actionDueToday} precisam de ação hoje</span></div><span aria-label={`${stage.count} leads nesta etapa`} className={styles.count}>{stage.count}</span></header>
              <details className={styles.healthPanel}>
                <summary>Saúde da etapa</summary>
                <dl>
                  <div><dt>Parados</dt><dd>{stage.health.stalled}</dd></div>
                  <div><dt>Tempo médio</dt><dd>{stage.health.averageHoursInStage}h</dd></div>
                  <div><dt>Conversão</dt><dd>{stage.health.conversionToNextPercent === null ? "—" : `${stage.health.conversionToNextPercent}%`}</dd></div>
                  <div><dt>Sem tarefa</dt><dd>{stage.health.withoutTask}</dd></div>
                  <div><dt>Sem contato 72h</dt><dd>{stage.health.withoutRecentContact}</dd></div>
                  <div><dt>Acima do limite</dt><dd>{stage.health.aboveExpectedLimit}</dd></div>
                </dl>
                <p>Conversão dos últimos {stage.health.conversionPeriodDays} dias{stage.health.expectedLimitHours ? ` · limite ${stage.health.expectedLimitHours}h` : ""}.</p>
              </details>
              <div className={styles.cards} onScroll={(event) => handleStageScroll(event, stage)} ref={(node) => { if (node && node.scrollTop === 0) node.scrollTop = Number(sessionStorage.getItem(columnScrollKey(stage.id)) ?? 0); }}>
                {stage.leads.map((lead) => (
                  <article className={styles.card} data-dragging={draggedLeadId === lead.id || undefined} draggable={!touchControls && screen.canWrite && !pending} key={lead.id} onClick={() => { if (!pending) openLeadCard(lead); }} onDragEnd={() => { setDraggedLeadId(null); setDropStageId(null); }} onDragStart={(event) => startDrag(event, lead)} onFocusCapture={() => prefetchLeadCard(lead)} onMouseEnter={() => prefetchLeadCard(lead)} onPointerDown={() => prefetchLeadCard(lead)} onTouchStart={() => prefetchLeadCard(lead)}>
                    <div className={styles.cardBody}>
                      <div className={styles.cardTop}><div className={styles.tags}><span className={styles.tag} data-tone={lead.priorityCode === "P1" ? "orange" : lead.priorityCode === "P2" ? "blue" : "purple"}>{lead.priorityCode ?? "Sem prioridade"}</span>{lead.formCompletionTag ? <span className={styles.tag} data-tone={lead.formCompletionTag === "Completo" ? "green" : "orange"}>{lead.formCompletionTag}</span> : null}{lead.formBudgetTag ? <span className={styles.tag} data-tone={lead.formBudgetTag === "GREEN BUDGET" ? "green" : lead.formBudgetTag === "SEM BUDGET" ? "red" : "yellow"}>{lead.formBudgetTag}</span> : null}{lead.pactoReady ? <span className={styles.tag} data-tone="green">PACTO pronto</span> : null}{(stage.code === "PROPOSAL" || stage.code === "NEGOTIATION") && lead.dealValueCents ? <span className={styles.tag} data-tone="green" title="Valor previsto">{dealMoney(lead.dealValueCents)}</span> : null}</div><div className={styles.cardTopActions}><button aria-label={`Arrastar ${lead.fullName}`} className={styles.dragHandle} disabled={!screen.canWrite || pending || touchControls} draggable={!touchControls && screen.canWrite && !pending} onClick={(event) => event.stopPropagation()} onFocus={() => prefetchLeadState(lead)} onMouseEnter={() => prefetchLeadState(lead)} onTouchStart={() => prefetchLeadState(lead)} title="Arrastar para outra etapa" type="button">⠿</button><span aria-label={`Responsável: ${lead.responsibleName}`} className={styles.avatarSquare} title={lead.responsibleName}>{lead.responsibleName.slice(0, 2).toUpperCase()}</span></div></div>
                      <div className={styles.cardTitle}><button aria-label={`Abrir ficha completa de ${lead.fullName}`} disabled={pending} draggable={false} onClick={(event) => { event.stopPropagation(); openLeadCard(lead); }} type="button">{lead.fullName}</button><span title="Pontuação de qualificação">{lead.score === null ? "—" : `${lead.score}/100`}</span></div>
                      {lead.jobTitle ? <p className={styles.subtitle}>{lead.jobTitle}</p> : null}
                      {showSubmissionDetails && lead.phone ? <p className={styles.phone}>{lead.phone}</p> : null}
                      {showSubmissionDetails ? <LeadFormResponseDetails compact responses={lead.formResponses} timeZone={screen.timeZone} /> : null}
                    </div>
                    <footer className={styles.cardFooter}>
                      <span aria-label={`Responsável: ${lead.responsibleName}`} className={styles.avatar} title={lead.responsibleName}>{lead.responsibleName.slice(0, 1).toUpperCase()}</span>
                      <button aria-label={`Abrir atividades de ${lead.fullName}`} disabled={pending} onClick={(event) => { event.stopPropagation(); openLeadCard(lead, "registrar-atividade"); }} title="Atividades" type="button"><Icon name="meu-dia" size={13} /></button>
                      <button aria-label={`Abrir tarefas de ${lead.fullName}`} disabled={pending} onClick={(event) => { event.stopPropagation(); openLeadCard(lead, "tarefas"); }} title="Tarefas e lembretes" type="button"><Icon name="agenda" size={13} /></button>
                      <button aria-label={`Abrir reuniões de ${lead.fullName}`} disabled={pending} onClick={(event) => { event.stopPropagation(); openLeadCard(lead, "reunioes"); }} title="Reuniões" type="button"><Icon name="mais" size={13} /></button>
                      <span className={styles.activity} title={`${lead.nextActionDescription ?? "Sem próxima atividade"} · ${formatDate(lead.nextActionAt, screen.timeZone)}`}><Icon name="relogio" size={12} />{lead.nextActionAt ? new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: screen.timeZone }).format(new Date(lead.nextActionAt)) : "Sem prazo"}</span>
                      <button aria-label={`Alterar etapa de ${lead.fullName}`} className={styles.moveButton} disabled={!screen.canWrite || pending} onClick={(event) => { event.stopPropagation(); void openTransition(lead); }} onFocus={() => prefetchLeadState(lead)} onMouseEnter={() => prefetchLeadState(lead)} onTouchStart={() => prefetchLeadState(lead)} title="Alterar etapa" type="button"><Icon name="seta-direita" size={13} /></button>
                      <button aria-label={`Mover ${lead.fullName} para outra etapa`} className={styles.mobileMoveButton} disabled={!screen.canWrite || pending} onClick={(event) => { event.stopPropagation(); void openTransition(lead); }} onFocus={() => prefetchLeadState(lead)} onTouchStart={() => prefetchLeadState(lead)} type="button">Mover para <Icon name="seta-direita" size={13} /></button>
                    </footer>
                  </article>
                ))}
                {stage.displayedCount === 0 ? <div className={styles.emptyLane}><Icon name="pipeline" size={20} /><p>Nenhum negócio nesta etapa</p><span>Os negócios aparecerão aqui ao entrar nesta fase.</span></div> : null}
                {stage.count > stage.leads.length ? <button className={styles.moreCards} disabled={loadingStageId === stage.id} onClick={() => void loadMore(stage)} type="button">{loadingStageId === stage.id ? "Carregando…" : `Carregar mais (${stage.leads.length} de ${stage.count})`}</button> : null}
              </div>
            </section>
          ))}
        </section>
      ) : (
        <section className="space-y-2">
          {cards.length === 0 ? <EmptyState description="Ajuste os filtros ou cadastre um lead para começar." title="Nenhum negócio neste recorte" /> : null}
          {visibleStages.some((stage) => stage.count > stage.displayedCount) ? (
            <p className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
              O quadro carrega automaticamente os próximos leads ao rolar cada etapa. Use a lista completa para consultar todos os registros deste recorte de uma só vez.
            </p>
          ) : null}
          <DataTableShell>
            <table className="w-full min-w-[900px] text-left text-sm">
              <thead className="sticky top-0 z-10 border-b bg-muted"><tr><th className="p-3">Lead</th><th className="p-3">Etapa</th><th className="p-3">Prioridade</th><th className="p-3">Responsável</th><th className="p-3">Próxima ação</th><th className="p-3">Ação</th></tr></thead>
              <tbody>{visibleStages.flatMap((stage) => stage.leads).map((lead) => (
                <tr className="border-b last:border-0" key={lead.id}><td className="p-3"><button className="font-medium underline" disabled={pending} onClick={() => openLeadCard(lead)} type="button">{lead.fullName}</button>{lead.formCompletionTag ? <span className={`${styles.tag} ml-2`} data-tone={lead.formCompletionTag === "Completo" ? "green" : "orange"}>{lead.formCompletionTag}</span> : null}{lead.formBudgetTag ? <span className={`${styles.tag} ml-2`} data-tone={lead.formBudgetTag === "GREEN BUDGET" ? "green" : lead.formBudgetTag === "SEM BUDGET" ? "red" : "yellow"}>{lead.formBudgetTag}</span> : null}{showSubmissionDetails ? <><div className="mt-1 text-xs text-muted-foreground">{[lead.jobTitle, lead.phone].filter(Boolean).join(" · ") || "Dados de contato não informados"}</div><LeadFormResponseDetails responses={lead.formResponses} timeZone={screen.timeZone} /></> : null}</td><td className="p-3"><span className="stage-badge">{lead.currentStageName}</span></td><td className="p-3">{lead.score === null ? "Ausente" : <span className="priority-badge" data-priority={lead.priorityCode}>{lead.priorityCode} · {lead.score}</span>}</td><td className="p-3">{lead.responsibleName}</td><td className="p-3">{lead.nextActionDescription ?? "Ausente"}</td><td className="p-3"><Button disabled={pending} onClick={() => openLeadCard(lead)} size="sm" type="button" variant="secondary">Abrir lead</Button></td></tr>
              ))}</tbody>
            </table>
          </DataTableShell>
        </section>
      )}

      {selectedLead ? (
        <AccessibleDialog backdropClassName={styles.drawerBackdrop ?? ""} busy={pending} labelledBy="transition-title" onDismiss={closeLeadDrawer} className={styles.opportunityDrawer ?? ""}>
          <div className={styles.drawerHeader}>
            <div><h2 className="text-xl font-bold" id="transition-title">{selectedLead.fullName}</h2><p className="mt-1 text-sm text-muted-foreground">Etapa atual: {selectedLead.currentStageName}</p></div>
            <button aria-label="Fechar painel" className={styles.drawerClose} disabled={pending} onClick={closeLeadDrawer} title="Fechar" type="button">×</button>
          </div>
          {!selectedLeadState || !selectedLeadOperations ? <p aria-live="polite" className="py-10 text-center text-sm text-muted-foreground">Carregando informações do lead…</p> : <>
          <section className="grid gap-3 rounded-md border p-4 sm:grid-cols-2" aria-label="Resumo do lead">
            <div><p className="text-xs text-muted-foreground">Telefone</p><p className="text-sm font-medium">{selectedLeadOperations.lead.normalizedPhone ?? "Não informado"}</p></div>
            <div><p className="text-xs text-muted-foreground">E-mail</p><p className="break-all text-sm font-medium">{selectedLeadOperations.lead.normalizedEmail ?? "Não informado"}</p></div>
            <div><p className="text-xs text-muted-foreground">Responsável</p><p className="text-sm font-medium">{selectedLeadOperations.lead.operationalOwner}</p></div>
            <div><p className="text-xs text-muted-foreground">Origem</p><p className="text-sm font-medium">{selectedLeadOperations.lead.sourceName}</p></div>
            <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Dor ou interesse</p><p className="text-sm">{selectedLeadOperations.lead.interestSummary ?? "Não informado"}</p></div>
            <div className="sm:col-span-2"><p className="text-xs text-muted-foreground">Próxima ação</p><p className="text-sm font-medium">{selectedLeadOperations.lead.nextAction ? `${selectedLeadOperations.lead.nextAction.title} · ${formatDate(selectedLeadOperations.lead.nextAction.dueAt, screen.timeZone)}` : "Nenhuma próxima ação agendada"}</p></div>
          </section>
          <section className="rounded-md border p-4" aria-label="Atividades recentes">
            <h3 className="font-semibold">Atividades recentes</h3>
            {selectedLeadOperations.timeline.length ? <ul className="mt-3 grid gap-2">{selectedLeadOperations.timeline.slice(0, 5).map((entry) => <li className="rounded-md bg-muted/30 p-3 text-sm" key={entry.id}><div className="flex justify-between gap-3"><strong>{entry.subject}</strong><span className="text-xs text-muted-foreground">{formatDate(entry.occurredAt, screen.timeZone)}</span></div>{entry.description ? <p className="mt-1 text-muted-foreground">{entry.description}</p> : null}</li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Nenhuma atividade registrada.</p>}
          </section>
          <section className="rounded-md border p-4" aria-label="Lembretes do lead">
            <h3 className="font-semibold">Lembretes e tarefas</h3>
            {selectedLeadOperations.tasks.length ? <ul className="mt-3 grid gap-2">{selectedLeadOperations.tasks.slice(0, 5).map((task) => <li className="flex items-start justify-between gap-3 rounded-md bg-muted/30 p-3 text-sm" key={task.id}><span>{task.title}</span><span className="text-xs text-muted-foreground">{formatDate(task.dueAt, screen.timeZone)}</span></li>)}</ul> : <p className="mt-2 text-sm text-muted-foreground">Nenhum lembrete pendente.</p>}
          </section>
          {screen.canWrite ? <form className="rounded-md border p-4" onSubmit={submitTransition}>
            <h3 className="font-semibold">Mover para outra etapa</h3>
            {screen.canCorrect ? <label className="mt-4 flex items-center gap-2 text-sm"><input name="managerCorrection" type="checkbox" /> Registrar como correção gerencial</label> : null}
            <label className="mt-4 block text-sm">Etapa de destino
              <select className="mt-1 w-full rounded-md border bg-background px-3 py-2" name="targetStageId" onChange={(event) => setRequestedStageId(event.target.value)} required value={requestedStageId}>
                <option value="">Selecione</option>
                {selectedLeadState.transitions.map((option) => <option key={option.stageId} value={option.stageId}>{option.name}{option.allowed ? "" : ` — ${option.blockReason}`}</option>)}
              </select>
            </label>
            {selectedLeadState.transitions.find((option) => option.stageId === requestedStageId)?.requiresDealDetails ? (
              <div className="mt-4 rounded-md border bg-muted/30 p-3">
                <p className="mb-3 text-sm font-medium">Dados da negociação</p>
                <LeadDealFields defaults={selectedLeadState.deal} now={drawerNow} timeZone={screen.timeZone} />
              </div>
            ) : null}
            <label className="mt-4 block text-sm">Motivo (opcional)
              <textarea className="mt-1 min-h-20 w-full rounded-md border bg-background px-3 py-2" name="reason" />
            </label>
            <label className="mt-4 block text-sm">Motivo de desqualificação (opcional)
              <select className="mt-1 w-full rounded-md border bg-background px-3 py-2" name="disqualificationReasonId"><option value="">Não se aplica</option>{selectedLeadState.disqualificationReasons.map((reason) => <option key={reason.id} value={reason.id}>{reason.name}</option>)}</select>
            </label>
            <div className="mt-6 flex justify-end gap-2"><Button disabled={pending} onClick={closeLeadDrawer} type="button" variant="secondary">Cancelar</Button><Button disabled={pending} type="submit">{pending ? "Salvando…" : "Confirmar transição"}</Button></div>
          </form> : null}
          </>}
        </AccessibleDialog>
      ) : null}
      {dealRequest ? <LeadDealDialog
        defaults={dealRequest.state.deal}
        description={`${dealRequest.lead.fullName} vai para ${dealRequest.option.name}. Informe quando será o retorno, o valor previsto e o resumo da negociação.`}
        onDismiss={() => setDealRequest(null)}
        onSubmit={(deal) => transition(dealRequest.lead, dealRequest.state, dealRequest.option, {
          reason: `Movido para ${dealRequest.option.name} pelo pipeline ${screen.pipelineName}.`,
          managerCorrection: false,
          confirmed: false,
          origin: "PIPELINE_BOARD",
          deal,
        })}
        submitLabel={`Mover para ${dealRequest.option.name}`}
        timeZone={screen.timeZone}
        title={`Mover para ${dealRequest.option.name}`}
      /> : null}
      {quickCreateOpen ? <QuickLeadDialog
        loadOptions={loadEntryOptions}
        onCreated={(message) => {
          setQuickCreateOpen(false);
          setNotice({ kind: "success", message });
          startRefresh(() => router.refresh());
        }}
        onDismiss={() => setQuickCreateOpen(false)}
        pipelineId={screen.pipelineId}
        pipelineName={screen.pipelineName}
      /> : null}
    </div>
  );
}
