-- Seed idempotente: roadmap roadmap-2027 v1 em rascunho (idempotencyKey roadmap-2027:v1).
-- Gerado por buildRoadmapSeedSql() em src/modules/roadmap/application/roadmap-seed.ts; não edite à mão.
DO $seed$
DECLARE
  ws UUID;
  actor UUID;
BEGIN
  SELECT id INTO ws FROM "workspaces" WHERE "slug" = 'politizai' AND "deletedAt" IS NULL;
  IF ws IS NULL THEN RETURN; END IF;
  SELECT id INTO actor FROM "actors" WHERE "workspaceId" = ws AND "type" = 'SYSTEM' ORDER BY "createdAt" ASC LIMIT 1;
  IF actor IS NULL THEN RETURN; END IF;
  PERFORM roadmap_import_document(ws, actor, $roadmap_json${
 "key": "roadmap-2027",
 "version": 1,
 "title": "Roadmap Politizai 2027",
 "status": "DRAFT",
 "period": {
  "start": "2026-12-01",
  "end": "2027-12-31",
  "focus": "2027-S1"
 },
 "vision": "Ser a plataforma de gestão, atendimento e relacionamento do poder público no Brasil. Os políticos são a porta de entrada, o volume e a prova; o setor público traz o ticket maior, o LTV maior e a esteira de produtos.",
 "sourceNote": "Rascunho do COO de 07/12/2026 (Roadmap_Politizai_2027.md v3). Números de hoje: PULSO, 30 dias até 07/12/2026. Metas: MAPA S1 2027 finalizado em 05/12/2026.",
 "horizons": [
  {
   "code": "AGORA",
   "label": "Agora",
   "start": "2026-12-01",
   "end": "2027-03-31",
   "meaning": "Compromisso: tem dono e marco"
  },
  {
   "code": "PROXIMO",
   "label": "Próximo",
   "start": "2027-04-01",
   "end": "2027-06-30",
   "meaning": "Intenção: entra se o checkpoint de abril confirmar"
  },
  {
   "code": "DEPOIS",
   "label": "Depois",
   "start": "2027-07-01",
   "end": "2027-12-31",
   "meaning": "Aposta: revisada em julho"
  }
 ],
 "objectives": [
  {
   "code": "O1",
   "emoji": "🎯",
   "title": "Converter mais o lead que já pagamos",
   "problem": "Só 38,4% dos agendados comparecem; o MAPA conta com 50%",
   "color": "#16a34a"
  },
  {
   "code": "O2",
   "emoji": "📈",
   "title": "Escalar o núcleo sem queimar o público",
   "problem": "Público ideal de cerca de 19 a 22 mil políticos; em 2027 viram cerca de 2 vezes esse número em leads",
   "color": "#2563eb"
  },
  {
   "code": "O3",
   "emoji": "🏛️",
   "title": "Subir ticket e LTV com o setor público",
   "problem": "Gabinete paga cerca de R$ 15 mil por ano; prefeitura, de R$ 24 a 40 mil, e pode comprar para várias secretarias",
   "color": "#7c3aed"
  },
  {
   "code": "O4",
   "emoji": "📣",
   "title": "Ter audiência própria e depender menos do anúncio",
   "problem": "Cerca de 14.840 leads não compram no semestre; tudo depende da Meta",
   "color": "#ea580c"
  },
  {
   "code": "O5",
   "emoji": "🪜",
   "title": "Ampliar a esteira e reter clientes",
   "problem": "Um produto e um preço; renovação começa no 3º tri",
   "color": "#0891b2"
  },
  {
   "code": "O6",
   "emoji": "🗳️",
   "title": "Preparar 2028",
   "problem": "Ano eleitoral: maior janela de venda, com regras legais",
   "color": "#be123c"
  }
 ],
 "kpis": [
  {
   "code": "K01",
   "objective": "O1",
   "label": "Comparecimento (realizadas ÷ agendadas)",
   "unit": "BPS",
   "direction": "UP",
   "source": "GROWTH_PLAN_RATIO",
   "sourceRef": "meetingsHeld/meetingsScheduled",
   "baseline": 3840,
   "baselineSource": "PULSO, 30 dias até 07/12/2026 (76 de 198)",
   "target": 5000,
   "targetDate": "2027-03-31",
   "featured": true,
   "baselineDate": "2026-12-07"
  },
  {
   "code": "K02",
   "objective": "O1",
   "label": "Agendamento (agendados ÷ leads)",
   "unit": "BPS",
   "direction": "UP",
   "source": "GROWTH_PLAN_RATIO",
   "sourceRef": "meetingsScheduled/leads",
   "baseline": 4120,
   "baselineSource": "PULSO, 30 dias até 07/12/2026 (198 de 481)",
   "target": 4500,
   "targetDate": "2027-03-31",
   "featured": false,
   "baselineDate": "2026-12-07"
  },
  {
   "code": "K03",
   "objective": "O1",
   "label": "CAC (mídia por contrato)",
   "unit": "CENTS",
   "direction": "DOWN",
   "source": "GROWTH_PLAN_RATIO",
   "sourceRef": "adSpendCents/newContracts",
   "baseline": 143386,
   "baselineSource": "PULSO, 30 dias até 07/12/2026 (custo de mídia por venda)",
   "target": 125100,
   "targetDate": "2027-06-30",
   "featured": true,
   "baselineDate": "2026-12-07"
  },
  {
   "code": "K04",
   "objective": "O1",
   "label": "Tempo até a 1ª resposta ao lead",
   "unit": "SECONDS",
   "direction": "DOWN",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "sem medição",
   "target": 60,
   "targetDate": "2027-01-31",
   "featured": false
  },
  {
   "code": "K05",
   "objective": "O2",
   "label": "Contratos novos no 1º semestre",
   "unit": "COUNT",
   "direction": "UP",
   "source": "GROWTH_PLAN_LINE",
   "sourceRef": "newContracts",
   "baseline": null,
   "baselineSource": "",
   "target": 374,
   "targetDate": "2027-06-30",
   "featured": true,
   "sourcePeriod": "PLAN_TO_DATE"
  },
  {
   "code": "K06",
   "objective": "O2",
   "label": "MRR no fim de jun/27",
   "unit": "CENTS",
   "direction": "UP",
   "source": "GROWTH_PLAN_LINE",
   "sourceRef": "mrrCents",
   "baseline": null,
   "baselineSource": "",
   "target": 47855600,
   "targetDate": "2027-06-30",
   "featured": true
  },
  {
   "code": "K07",
   "objective": "O2",
   "label": "Custo por lead (CPL)",
   "unit": "CENTS",
   "direction": "DOWN",
   "source": "GROWTH_PLAN_RATIO",
   "sourceRef": "adSpendCents/leads",
   "baseline": 2087,
   "baselineSource": "PULSO, 30 dias até 07/12/2026",
   "target": 3500,
   "targetDate": "2027-06-30",
   "featured": false,
   "baselineDate": "2026-12-07"
  },
  {
   "code": "K08",
   "objective": "O2",
   "label": "% de gabinetes novos entre os leads",
   "unit": "BPS",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "sem medição",
   "target": 6000,
   "targetDate": "2027-06-30",
   "featured": false
  },
  {
   "code": "K09",
   "objective": "O3",
   "label": "Contratos públicos assinados (as 7 em andamento)",
   "unit": "COUNT",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": 0,
   "baselineSource": "José, 05/12/2026: 7 em dispensa ou inexigibilidade, nenhum assinado",
   "target": 7,
   "targetDate": "2027-03-31",
   "featured": true,
   "baselineDate": "2026-12-05"
  },
  {
   "code": "K10",
   "objective": "O3",
   "label": "Novos contratos públicos além das 7",
   "unit": "COUNT",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": 0,
   "baselineSource": "",
   "target": 5,
   "targetDate": "2027-06-30",
   "featured": false,
   "baselineDate": "2026-12-05"
  },
  {
   "code": "K11",
   "objective": "O3",
   "label": "Ciclo de venda pública (dias)",
   "unit": "COUNT",
   "direction": "DOWN",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "sem medição",
   "target": 90,
   "targetDate": "2027-06-30",
   "featured": false
  },
  {
   "code": "K12",
   "objective": "O4",
   "label": "% de contratos fora do anúncio",
   "unit": "BPS",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "sem medição (estimativa do COO: quase todos vêm de anúncio)",
   "target": 1500,
   "targetDate": "2027-06-30",
   "featured": true
  },
  {
   "code": "K13",
   "objective": "O4",
   "label": "Abertura da newsletter",
   "unit": "BPS",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "newsletter ainda não existe",
   "target": 3000,
   "targetDate": "2027-06-30",
   "featured": false
  },
  {
   "code": "K14",
   "objective": "O5",
   "label": "Cancelamento anual",
   "unit": "BPS",
   "direction": "DOWN",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "",
   "target": 800,
   "targetDate": "2027-12-31",
   "featured": false
  },
  {
   "code": "K15",
   "objective": "O5",
   "label": "Renovação no mês 9",
   "unit": "BPS",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": null,
   "baselineSource": "",
   "target": 8500,
   "targetDate": "2027-12-31",
   "featured": false
  },
  {
   "code": "K16",
   "objective": "O6",
   "label": "Parecer jurídico da oferta Eleição 2028",
   "unit": "BOOLEAN",
   "direction": "UP",
   "source": "MANUAL",
   "sourceRef": null,
   "baseline": 0,
   "baselineSource": "",
   "target": 1,
   "targetDate": "2027-09-30",
   "featured": false,
   "baselineDate": "2026-12-07"
  }
 ],
 "initiatives": [
  {
   "code": "T01",
   "title": "Anúncio Meta e página com formulário \"Forms Mandato\" (F1)",
   "objective": "O2",
   "area": "AQUISICAO",
   "status": "RODANDO",
   "horizon": "AGORA",
   "startDate": "2026-12-01",
   "endDate": "2027-06-30",
   "owner": "marketing",
   "currentState": "Em 30 dias: R$ 124 por reunião realizada e 5 vendas (segundo o PULSO, 07/12)",
   "why": null,
   "nextStep": "Voltar a verba para o Forms Mandato e reativar os vídeos que venderam",
   "whenLabel": "já",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 1,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K05",
    "K07"
   ],
   "dependsOn": []
  },
  {
   "code": "T02",
   "title": "Formulário nativo da Meta",
   "objective": "O1",
   "area": "AQUISICAO",
   "status": "RODANDO_SEM_RESULTADO",
   "horizon": "AGORA",
   "startDate": "2026-12-08",
   "endDate": "2026-12-15",
   "owner": "marketing",
   "currentState": "Ficou com 58% da verba da semana; 263 leads e 0 vendas (segundo o PULSO, 07/12)",
   "why": null,
   "nextStep": "Cortar ou reduzir ao mínimo",
   "whenLabel": "já",
   "impact": 0.7,
   "effort": 0.1,
   "critical": false,
   "priority": 1,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K02"
   ],
   "dependsOn": []
  },
  {
   "code": "T03",
   "title": "Reaquecimento de quem não agendou (F4)",
   "objective": "O1",
   "area": "AQUISICAO",
   "status": "PRONTO_PARA_COMECAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-03-31",
   "owner": "marketing e pré-vendas",
   "currentState": "Os leads que não compraram estão no CRM",
   "why": null,
   "nextStep": "Sequência de 30, 60 e 90 dias por WhatsApp, e-mail e anúncio",
   "whenLabel": "jan/27",
   "impact": 0.65,
   "effort": 0.3,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K02"
   ],
   "dependsOn": []
  },
  {
   "code": "T04",
   "title": "Quiz \"Diagnóstico do mandato\" (F2)",
   "objective": "O2",
   "area": "AQUISICAO",
   "status": "PRECISA_CONSTRUIR",
   "horizon": "PROXIMO",
   "startDate": "2027-03-01",
   "endDate": "2027-05-31",
   "owner": "marketing e dev",
   "currentState": "Só a ideia",
   "why": null,
   "nextStep": "Dev monta; marketing escreve as perguntas",
   "whenLabel": "jan e fev/27",
   "impact": 0.45,
   "effort": 0.6,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K05"
   ],
   "dependsOn": []
  },
  {
   "code": "T05",
   "title": "Vídeo de vendas, VSL (F3)",
   "objective": "O2",
   "area": "AQUISICAO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-03-01",
   "endDate": "2027-05-31",
   "owner": "marketing",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Roteiro com produto, cases e agendamento",
   "whenLabel": "fev/27",
   "impact": 0.3,
   "effort": 0.5,
   "critical": false,
   "priority": 5,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K05"
   ],
   "dependsOn": []
  },
  {
   "code": "T06",
   "title": "Indicação de clientes",
   "objective": "O4",
   "area": "AQUISICAO",
   "status": "A_CONFIRMAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "vendas e atendimento",
   "currentState": "Confirmar se já existe",
   "why": null,
   "nextStep": "Regra: crédito ou 1 mês grátis por gabinete que fechar",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K12"
   ],
   "dependsOn": []
  },
  {
   "code": "T07",
   "title": "Prospecção ativa (squad próprio)",
   "objective": "O2",
   "area": "AQUISICAO",
   "status": "PRONTO_PARA_COMECAR",
   "horizon": "DEPOIS",
   "startDate": "2027-07-01",
   "endDate": "2027-12-31",
   "owner": "vendas",
   "currentState": "Já rodou e foi desligada porque o anúncio era mais eficiente",
   "why": null,
   "nextStep": "Volta no 2º semestre",
   "whenLabel": "jul/27",
   "impact": 0.55,
   "effort": 0.75,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K12"
   ],
   "dependsOn": []
  },
  {
   "code": "T08",
   "title": "Eventos e associações de vereadores e de municípios",
   "objective": "O3",
   "area": "AQUISICAO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-06-30",
   "owner": "José e marketing",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Calendário de congressos de 2027",
   "whenLabel": "2º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T09",
   "title": "LinkedIn dos sócios",
   "objective": "O4",
   "area": "AQUISICAO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-06-30",
   "owner": "sócios",
   "currentState": "Nada",
   "why": null,
   "nextStep": "2 posts por semana para gestores e deputados",
   "whenLabel": "2º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 5,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K12"
   ],
   "dependsOn": []
  },
  {
   "code": "T10",
   "title": "ICP escrito (cidade com mais de 25 a 30 mil habitantes, cargo, gabinete)",
   "objective": "O2",
   "area": "PUBLICO_ALVO",
   "status": "RODANDO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "VENDAS",
   "currentState": "`icp.md`, mantido pelo VENDAS",
   "why": null,
   "nextStep": "Refinar com ganhos e perdas de dezembro",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K08"
   ],
   "dependsOn": []
  },
  {
   "code": "T11",
   "title": "Filtro de população da cidade no formulário",
   "objective": "O2",
   "area": "PUBLICO_ALVO",
   "status": "PRECISA_CONSTRUIR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "marketing e dev",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Pergunta \"cidade\" no formulário; quem fica abaixo do corte vai para o Essencial",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K08"
   ],
   "dependsOn": []
  },
  {
   "code": "T12",
   "title": "Nota do lead (lead scoring)",
   "objective": "O1",
   "area": "PUBLICO_ALVO",
   "status": "PRECISA_CONSTRUIR",
   "horizon": "PROXIMO",
   "startDate": "2027-02-01",
   "endDate": "2027-04-30",
   "owner": "dev e VENDAS",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Nota pela população da cidade, cargo, mandato e quem preencheu",
   "whenLabel": "fev/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K01"
   ],
   "dependsOn": []
  },
  {
   "code": "T13",
   "title": "Mensagem por persona (político, chefe de gabinete, assessor, secretário, gestor)",
   "objective": "O2",
   "area": "PUBLICO_ALVO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-02-01",
   "endDate": "2027-03-31",
   "owner": "marketing",
   "currentState": "Um único discurso para todos",
   "why": null,
   "nextStep": "1 criativo e 1 página por persona",
   "whenLabel": "fev e mar/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K02"
   ],
   "dependsOn": []
  },
  {
   "code": "T14",
   "title": "Lead agrupado por gabinete no CRM",
   "objective": "O2",
   "area": "PUBLICO_ALVO",
   "status": "PRECISA_CONSTRUIR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-03-31",
   "owner": "dev",
   "currentState": "Leads soltos e duplicados (pendência 13)",
   "why": null,
   "nextStep": "Dev agrupa por gabinete",
   "whenLabel": "1º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T15",
   "title": "Público parecido com quem já é cliente (lookalike)",
   "objective": "O2",
   "area": "PUBLICO_ALVO",
   "status": "A_CONFIRMAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "marketing",
   "currentState": "Confirmar se a lista de clientes já sobe na Meta",
   "why": null,
   "nextStep": "Subir a lista de clientes e criar o público parecido",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K07"
   ],
   "dependsOn": []
  },
  {
   "code": "T16",
   "title": "Documentação para dispensa e inexigibilidade de licitação",
   "objective": "O3",
   "area": "SETOR_PUBLICO",
   "status": "RODANDO",
   "horizon": "AGORA",
   "startDate": "2026-12-01",
   "endDate": "2027-06-30",
   "owner": "José",
   "currentState": "Pronta (segundo o José)",
   "why": null,
   "nextStep": "Manter atualizada",
   "whenLabel": "já",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K09"
   ],
   "dependsOn": []
  },
  {
   "code": "T17",
   "title": "5 prefeituras e 2 secretarias em dispensa ou inexigibilidade",
   "objective": "O3",
   "area": "SETOR_PUBLICO",
   "status": "RODANDO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-03-31",
   "owner": "José e vendas",
   "currentState": "Em andamento",
   "why": null,
   "nextStep": "Fechar as 7 e transformar em cases",
   "whenLabel": "1º tri/27",
   "impact": 0.85,
   "effort": 0.25,
   "critical": true,
   "priority": 1,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K09"
   ],
   "dependsOn": []
  },
  {
   "code": "T18",
   "title": "Escada político → prefeitura",
   "objective": "O3",
   "area": "SETOR_PUBLICO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-15",
   "endDate": "2027-06-30",
   "owner": "vendas e atendimento",
   "currentState": "Clientes políticos que podem abrir portas",
   "why": null,
   "nextStep": "Mapear quais clientes têm ligação com o executivo da cidade",
   "whenLabel": "jan/27",
   "impact": 0.8,
   "effort": 0.35,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K10"
   ],
   "dependsOn": []
  },
  {
   "code": "T19",
   "title": "Expansão dentro da prefeitura (1 secretaria → outras secretarias e órgãos)",
   "objective": "O3",
   "area": "SETOR_PUBLICO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-06-30",
   "owner": "vendas",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Proposta de expansão 90 dias depois da implantação",
   "whenLabel": "2º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K10"
   ],
   "dependsOn": []
  },
  {
   "code": "T20",
   "title": "Página e anúncio de Gestão Pública (F5)",
   "objective": "O3",
   "area": "SETOR_PUBLICO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-09-30",
   "owner": "marketing",
   "currentState": "Nada; depende dos cases das 7",
   "why": null,
   "nextStep": "Página \"prefeitura que atende melhor\"",
   "whenLabel": "abr/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K10",
    "K11"
   ],
   "dependsOn": []
  },
  {
   "code": "T21",
   "title": "Cidades vizinhas e consórcios a partir de um case",
   "objective": "O3",
   "area": "SETOR_PUBLICO",
   "status": "DO_ZERO",
   "horizon": "DEPOIS",
   "startDate": "2027-07-01",
   "endDate": "2027-12-31",
   "owner": "vendas",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Lista de cidades parecidas por região",
   "whenLabel": "2º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K10"
   ],
   "dependsOn": []
  },
  {
   "code": "T22",
   "title": "Grátis: newsletter, manual, aula, quiz e kit",
   "objective": "O5",
   "area": "ESTEIRA",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-02-28",
   "owner": "marketing",
   "currentState": "R$ 0",
   "why": null,
   "nextStep": "Item A.3.4",
   "whenLabel": "jan e fev/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K12"
   ],
   "dependsOn": []
  },
  {
   "code": "T23",
   "title": "Plano Essencial (cidades menores)",
   "objective": "O5",
   "area": "ESTEIRA",
   "status": "PRECISA_CONSTRUIR",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-06-30",
   "owner": "José e vendas",
   "currentState": "R$ 600 a 700 por mês",
   "why": null,
   "nextStep": "Definir o pacote até abr e testar em mai",
   "whenLabel": "abr a jun/27",
   "impact": 0.6,
   "effort": 0.7,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T24",
   "title": "Plano completo para gabinetes (núcleo)",
   "objective": "O5",
   "area": "ESTEIRA",
   "status": "RODANDO",
   "horizon": "AGORA",
   "startDate": "2026-12-01",
   "endDate": "2027-12-31",
   "owner": "vendas",
   "currentState": "cerca de R$ 15.000 por ano",
   "why": null,
   "nextStep": "Manter",
   "whenLabel": "já",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 1,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T25",
   "title": "Deputados estaduais e federais",
   "objective": "O2",
   "area": "ESTEIRA",
   "status": "PRONTO_PARA_COMECAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-02-28",
   "owner": "vendas e marketing",
   "currentState": "cerca de R$ 30.000 por ano",
   "why": null,
   "nextStep": "O produto é o mesmo; falta oferta e mensagem próprias",
   "whenLabel": "jan e fev/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T26",
   "title": "Gestão pública (prefeitura, secretaria, órgão)",
   "objective": "O3",
   "area": "ESTEIRA",
   "status": "RODANDO",
   "horizon": "AGORA",
   "startDate": "2026-12-01",
   "endDate": "2027-12-31",
   "owner": "José e vendas",
   "currentState": "R$ 15.000 a 40.000 por ano",
   "why": null,
   "nextStep": "Item A.3.2",
   "whenLabel": "já",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T27",
   "title": "Módulos extras e mais usuários (venda adicional)",
   "objective": "O5",
   "area": "ESTEIRA",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-06-30",
   "owner": "José e dev",
   "currentState": "a definir",
   "why": null,
   "nextStep": "Lista de módulos que o cliente já pede",
   "whenLabel": "2º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T28",
   "title": "Eleição 2028",
   "objective": "O6",
   "area": "ESTEIRA",
   "status": "DO_ZERO",
   "horizon": "DEPOIS",
   "startDate": "2027-07-01",
   "endDate": "2027-12-31",
   "owner": "José",
   "currentState": "a definir",
   "why": null,
   "nextStep": "Oferta e parecer jurídico",
   "whenLabel": "2º semestre/27",
   "impact": 0.85,
   "effort": 0.85,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K16"
   ],
   "dependsOn": []
  },
  {
   "code": "T29",
   "title": "Newsletter de 1 ou 2 edições por semana sobre estratégia, tecnologia e IA na gestão pública",
   "objective": "O4",
   "area": "CONTEUDO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-03-31",
   "owner": "marketing e José",
   "currentState": "Base de leads no CRM (precisa de consentimento)",
   "why": null,
   "nextStep": "Escolher nome, ferramenta e linha editorial; primeira edição",
   "whenLabel": "jan/27",
   "impact": 0.55,
   "effort": 0.3,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K13",
    "K12"
   ],
   "dependsOn": []
  },
  {
   "code": "T30",
   "title": "\"Manual do Dono do Mandato\" (estratégias do digital aplicadas ao mandato)",
   "objective": "O4",
   "area": "CONTEUDO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-02-28",
   "owner": "marketing e José",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Escrever a 1ª versão com IA e revisão do José",
   "whenLabel": "jan e fev/27",
   "impact": 0.55,
   "effort": 0.3,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K12"
   ],
   "dependsOn": []
  },
  {
   "code": "T31",
   "title": "\"Manual da Prefeitura Digital\" (a mesma ideia para gestores)",
   "objective": "O4",
   "area": "CONTEUDO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-04-30",
   "owner": "marketing",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Escrever depois dos cases das 7",
   "whenLabel": "abr/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T32",
   "title": "Aula ao vivo mensal (F6)",
   "objective": "O4",
   "area": "CONTEUDO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-05-01",
   "endDate": "2027-06-30",
   "owner": "José",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Primeira aula",
   "whenLabel": "mai/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T33",
   "title": "Kit de modelos grátis (roteiro de atendimento, calendário de conteúdo, painel do gabinete)",
   "objective": "O4",
   "area": "CONTEUDO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-03-01",
   "endDate": "2027-03-31",
   "owner": "marketing",
   "currentState": "Nada",
   "why": null,
   "nextStep": "3 modelos",
   "whenLabel": "mar/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 5,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T34",
   "title": "Lista e conteúdo para marketeiros políticos",
   "objective": "O6",
   "area": "MARKETEIROS",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-03-01",
   "endDate": "2027-06-30",
   "owner": "marketing",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Edição da newsletter para marketeiros e lista de agências",
   "whenLabel": "mar/27",
   "impact": 0.4,
   "effort": 0.3,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T35",
   "title": "Programa de parceiros (indicação ou revenda com comissão)",
   "objective": "O6",
   "area": "MARKETEIROS",
   "status": "DO_ZERO",
   "horizon": "DEPOIS",
   "startDate": "2027-07-01",
   "endDate": "2027-12-31",
   "owner": "José e vendas",
   "currentState": "Nada",
   "why": null,
   "nextStep": "Regras e contrato",
   "whenLabel": "2º semestre/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": []
  },
  {
   "code": "T36",
   "title": "Relatório de quinta para o cliente",
   "objective": "O5",
   "area": "CLIENTES",
   "status": "A_CONFIRMAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "sócio de atendimento",
   "currentState": null,
   "why": null,
   "nextStep": "Confirmar se já está rodando",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K14"
   ],
   "dependsOn": []
  },
  {
   "code": "T37",
   "title": "Pix Automático",
   "objective": "O5",
   "area": "CLIENTES",
   "status": "A_CONFIRMAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "sócio de atendimento",
   "currentState": null,
   "why": null,
   "nextStep": "Confirmar se já está rodando",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 2,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K14"
   ],
   "dependsOn": []
  },
  {
   "code": "T38",
   "title": "Ativação em até 7 dias",
   "objective": "O5",
   "area": "CLIENTES",
   "status": "A_CONFIRMAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "sócio de atendimento",
   "currentState": null,
   "why": null,
   "nextStep": "Medir o prazo atual",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K14"
   ],
   "dependsOn": []
  },
  {
   "code": "T39",
   "title": "Termômetro de uso, para agir antes do cancelamento",
   "objective": "O5",
   "area": "CLIENTES",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-04-01",
   "endDate": "2027-06-30",
   "owner": "sócio de atendimento",
   "currentState": null,
   "why": null,
   "nextStep": "Definir os sinais de risco",
   "whenLabel": "2º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 4,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K14"
   ],
   "dependsOn": []
  },
  {
   "code": "T40",
   "title": "Renovação a partir do mês 9",
   "objective": "O5",
   "area": "CLIENTES",
   "status": "DO_ZERO",
   "horizon": "DEPOIS",
   "startDate": "2027-07-01",
   "endDate": "2027-12-31",
   "owner": "sócio de atendimento",
   "currentState": null,
   "why": null,
   "nextStep": "Os primeiros clientes chegam ao mês 9 no 3º tri",
   "whenLabel": "3º tri/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K15"
   ],
   "dependsOn": []
  },
  {
   "code": "T41",
   "title": "Número da Politizai na API oficial do WhatsApp (empresa verificada na Meta e nome aprovado)",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "BLOQUEADO",
   "horizon": "AGORA",
   "startDate": "2026-12-08",
   "endDate": "2027-01-31",
   "owner": "José e dev",
   "currentState": null,
   "why": "Base de tudo abaixo: disparos com modelo aprovado, sem risco de número bloqueado",
   "nextStep": "Verificar a empresa na Meta e escolher a ferramenta de API já em dez/26",
   "whenLabel": "dez/26 a jan/27",
   "impact": 0.92,
   "effort": 0.65,
   "critical": true,
   "priority": 2,
   "blocker": "A política da Meta (WhatsApp Business Messaging Policy, atualizada em 23/09/2026, seção 'Policy on Government and Political Use') proíbe o uso da WhatsApp Business Platform por políticos e por empresas que prestam serviços ligados a política. O próprio CRM registrou a Politizai como INELIGIBLE em 30/09/2026 (docs/WHATSAPP_CLOUD_API.md). Decisão D-02 em aberto.",
   "proposedBy": null,
   "kpis": [
    "K04"
   ],
   "dependsOn": []
  },
  {
   "code": "T42",
   "title": "Coexistência: o mesmo número na API e no app WhatsApp Business da pré-vendas",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "BLOQUEADO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "dev",
   "currentState": null,
   "why": "A pré-vendas continua conversando pelo app, e a automação roda por trás",
   "nextStep": "Ativar a coexistência no número oficial",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": true,
   "priority": 2,
   "blocker": "A política da Meta (WhatsApp Business Messaging Policy, atualizada em 23/09/2026, seção 'Policy on Government and Political Use') proíbe o uso da WhatsApp Business Platform por políticos e por empresas que prestam serviços ligados a política. O próprio CRM registrou a Politizai como INELIGIBLE em 30/09/2026 (docs/WHATSAPP_CLOUD_API.md). Decisão D-02 em aberto.",
   "proposedBy": null,
   "kpis": [
    "K04"
   ],
   "dependsOn": [
    "T41"
   ]
  },
  {
   "code": "T43",
   "title": "Lead do anúncio cai direto no WhatsApp (redirect automático) e entra na fila de atendimento do CRM",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "BLOQUEADO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "dev e marketing",
   "currentState": null,
   "why": "Fim do lead \"perdido\" entre o formulário e o primeiro contato",
   "nextStep": "Botão e redirect na página; fila no CRM com origem do anúncio",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": true,
   "priority": 2,
   "blocker": "A política da Meta (WhatsApp Business Messaging Policy, atualizada em 23/09/2026, seção 'Policy on Government and Political Use') proíbe o uso da WhatsApp Business Platform por políticos e por empresas que prestam serviços ligados a política. O próprio CRM registrou a Politizai como INELIGIBLE em 30/09/2026 (docs/WHATSAPP_CLOUD_API.md). Decisão D-02 em aberto.",
   "proposedBy": null,
   "kpis": [
    "K04"
   ],
   "dependsOn": [
    "T41"
   ]
  },
  {
   "code": "T44",
   "title": "Agente de IA faz o primeiro atendimento e passa para a pré-vendas",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "BLOQUEADO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "José, dev e VENDAS",
   "currentState": null,
   "why": "Resposta em menos de 1 minuto, 24 horas por dia; qualifica (cidade, cargo, gabinete) e já oferece horário",
   "nextStep": "Roteiro da IA e regra de quando passa para a pessoa",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": true,
   "priority": 2,
   "blocker": "A política da Meta (WhatsApp Business Messaging Policy, atualizada em 23/09/2026, seção 'Policy on Government and Political Use') proíbe o uso da WhatsApp Business Platform por políticos e por empresas que prestam serviços ligados a política. O próprio CRM registrou a Politizai como INELIGIBLE em 30/09/2026 (docs/WHATSAPP_CLOUD_API.md). Decisão D-02 em aberto.",
   "proposedBy": null,
   "kpis": [
    "K04"
   ],
   "dependsOn": [
    "T41"
   ]
  },
  {
   "code": "T45",
   "title": "Follow-up automático (quantidade de mensagens, datas e fluxos)",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-15",
   "endDate": "2027-03-31",
   "owner": "pré-vendas e marketing",
   "currentState": null,
   "why": "Nenhum lead fica sem retorno",
   "nextStep": "Cadências do item A.3.5",
   "whenLabel": "jan e fev/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 2,
   "blocker": "Depende do caminho escolhido na decisão D-02 (sem API oficial do WhatsApp).",
   "proposedBy": null,
   "kpis": [
    "K01"
   ],
   "dependsOn": []
  },
  {
   "code": "T46",
   "title": "Confirmação de reunião com bônus liberado depois da call",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-01-31",
   "owner": "pré-vendas e marketing",
   "currentState": null,
   "why": "Subir o comparecimento",
   "nextStep": "Fluxo D-1, 2 horas antes e 15 minutos antes; o bônus é entregue só para quem compareceu",
   "whenLabel": "jan/27",
   "impact": null,
   "effort": null,
   "critical": true,
   "priority": 2,
   "blocker": "Depende do caminho escolhido na decisão D-02 (sem API oficial do WhatsApp).",
   "proposedBy": null,
   "kpis": [
    "K01"
   ],
   "dependsOn": []
  },
  {
   "code": "T47",
   "title": "Disparos de ofertas, bônus e iscas para o lead voltar a conversar",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-02-01",
   "endDate": "2027-03-31",
   "owner": "marketing",
   "currentState": null,
   "why": "Reabrir lead parado sem gastar anúncio",
   "nextStep": "Calendário mensal de disparos para quem aceitou receber",
   "whenLabel": "fev/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": "Depende do caminho escolhido na decisão D-02 (sem API oficial do WhatsApp).",
   "proposedBy": null,
   "kpis": [
    "K01"
   ],
   "dependsOn": []
  },
  {
   "code": "T48",
   "title": "Remarketing automático (WhatsApp, anúncio e e-mail a partir da etapa no CRM)",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "DO_ZERO",
   "horizon": "PROXIMO",
   "startDate": "2027-03-01",
   "endDate": "2027-06-30",
   "owner": "marketing e dev",
   "currentState": null,
   "why": "Cada etapa parada recebe uma mensagem certa",
   "nextStep": "Públicos da Meta por etapa do CRM e fluxos por etapa",
   "whenLabel": "fev e mar/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": "Depende do caminho escolhido na decisão D-02 (sem API oficial do WhatsApp).",
   "proposedBy": null,
   "kpis": [
    "K01"
   ],
   "dependsOn": []
  },
  {
   "code": "T49",
   "title": "Painel do WhatsApp no CRM (respostas, agendados pela IA, comparecimento por fluxo)",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-02-01",
   "endDate": "2027-02-28",
   "owner": "dev e PULSO",
   "currentState": null,
   "why": "Saber qual fluxo funciona",
   "nextStep": "Campos de origem do fluxo em cada reunião",
   "whenLabel": "fev/27",
   "impact": null,
   "effort": null,
   "critical": false,
   "priority": 3,
   "blocker": null,
   "proposedBy": null,
   "kpis": [],
   "dependsOn": [
    "T41"
   ]
  },
  {
   "code": "T50",
   "title": "Confirmação e follow-up assistidos sem API: o CRM gera a mensagem pronta e o link wa.me; a pré-vendas envia pelo app WhatsApp Business; reforço por e-mail e convite de agenda",
   "objective": "O1",
   "area": "WHATSAPP_CONVERSAO",
   "status": "DO_ZERO",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-02-15",
   "owner": "José, dev e pré-vendas",
   "currentState": "O CRM já registra atividades e tem canal de e-mail",
   "why": "Subir o comparecimento de 38,4% para 50% sem depender da API oficial, que a política da Meta proíbe para serviços políticos",
   "nextStep": "José decidir D-02; dev criar a fila de confirmação no CRM",
   "whenLabel": "jan/27",
   "impact": 0.85,
   "effort": 0.4,
   "critical": true,
   "priority": 2,
   "blocker": null,
   "proposedBy": "COO (rascunho, aguarda José)",
   "kpis": [
    "K01",
    "K04"
   ],
   "dependsOn": []
  },
  {
   "code": "T51",
   "title": "Ondas de contratação: +2 vendedores e +1 pré-vendas em jan, mar e mai (time completo: 8 e 4)",
   "objective": "O2",
   "area": "AQUISICAO",
   "status": "PRONTO_PARA_COMECAR",
   "horizon": "AGORA",
   "startDate": "2027-01-04",
   "endDate": "2027-05-31",
   "owner": "José",
   "currentState": "MAPA S1 2027 finalizado com as ondas",
   "why": "A capacidade de venda do MAPA vem dos vendedores",
   "nextStep": "Abrir as vagas da 1ª onda",
   "whenLabel": "jan, mar e mai/27",
   "impact": 0.88,
   "effort": 0.6,
   "critical": true,
   "priority": 1,
   "blocker": null,
   "proposedBy": null,
   "kpis": [
    "K05",
    "K03"
   ],
   "dependsOn": []
  }
 ],
 "milestones": [
  {
   "code": "M1",
   "title": "WhatsApp ou alternativa no ar (conversão)",
   "date": "2027-01-31",
   "ifMissed": "Segurar quiz e VSL e pôr o dev 100% na conversão",
   "kpis": [
    "K04"
   ],
   "criteria": [
    {
     "text": "Lead do anúncio recebe 1ª resposta em até 1 minuto",
     "kpi": "K04",
     "met": null,
     "note": null
    },
    {
     "text": "Confirmação de reunião com bônus rodando",
     "kpi": null,
     "met": null,
     "note": null
    },
    {
     "text": "Caminho da decisão D-02 implantado",
     "kpi": null,
     "met": null,
     "note": null
    }
   ]
  },
  {
   "code": "M2",
   "title": "Fim do 1º trimestre",
   "date": "2027-03-31",
   "ifMissed": "Revisar a 3ª onda de contratação e as metas do 2º tri",
   "kpis": [
    "K01",
    "K09"
   ],
   "criteria": [
    {
     "text": "131 contratos no trimestre (32 + 40 + 59)",
     "kpi": null,
     "met": null,
     "note": null
    },
    {
     "text": "Comparecimento de 50%",
     "kpi": "K01",
     "met": null,
     "note": null
    },
    {
     "text": "As 7 públicas assinadas",
     "kpi": "K09",
     "met": null,
     "note": null
    },
    {
     "text": "Newsletter saindo 2 vezes por semana",
     "kpi": null,
     "met": null,
     "note": null
    }
   ]
  },
  {
   "code": "CK-ABR",
   "title": "Checkpoint de abril",
   "date": "2027-04-15",
   "ifMissed": "O Próximo é replanejado; o MAPA só muda se o José pedir",
   "kpis": [],
   "criteria": [
    {
     "text": "Previsto × realizado do 1º tri revisado",
     "kpi": null,
     "met": null,
     "note": null
    },
    {
     "text": "Verba pública decidida",
     "kpi": null,
     "met": null,
     "note": null
    },
    {
     "text": "Pacote do Essencial decidido",
     "kpi": null,
     "met": null,
     "note": null
    },
    {
     "text": "Ordem do Próximo confirmada",
     "kpi": null,
     "met": null,
     "note": null
    }
   ]
  },
  {
   "code": "M3",
   "title": "Fim do 1º semestre",
   "date": "2027-06-30",
   "ifMissed": "O roadmap do 2º semestre nasce do que funcionou",
   "kpis": [
    "K05",
    "K06",
    "K10",
    "K12"
   ],
   "criteria": [
    {
     "text": "374 contratos",
     "kpi": "K05",
     "met": null,
     "note": null
    },
    {
     "text": "MRR de R$ 478.556",
     "kpi": "K06",
     "met": null,
     "note": null
    },
    {
     "text": "15% dos contratos fora do anúncio",
     "kpi": "K12",
     "met": null,
     "note": null
    },
    {
     "text": "+5 contratos públicos",
     "kpi": "K10",
     "met": null,
     "note": null
    },
    {
     "text": "Decisão sobre o Essencial",
     "kpi": null,
     "met": null,
     "note": null
    }
   ]
  },
  {
   "code": "M4",
   "title": "Oferta Eleição 2028 aprovada",
   "date": "2027-09-30",
   "ifMissed": "Adiar o lançamento",
   "kpis": [
    "K16"
   ],
   "criteria": [
    {
     "text": "Parecer jurídico favorável",
     "kpi": "K16",
     "met": null,
     "note": null
    },
    {
     "text": "Oferta testada com 10 pré-candidatos",
     "kpi": null,
     "met": null,
     "note": null
    }
   ]
  },
  {
   "code": "M5",
   "title": "Ano fechado",
   "date": "2027-12-31",
   "ifMissed": "Ajustar o roadmap de 2028",
   "kpis": [
    "K15"
   ],
   "criteria": [
    {
     "text": "30% dos contratos fora do anúncio",
     "kpi": null,
     "met": null,
     "note": null
    },
    {
     "text": "Renovação de 85% ou mais",
     "kpi": "K15",
     "met": null,
     "note": null
    },
    {
     "text": "Base pronta para 2028",
     "kpi": null,
     "met": null,
     "note": null
    }
   ]
  }
 ],
 "decisions": [
  {
   "code": "D-01",
   "title": "Aprovar o roadmap 2027",
   "owner": "José",
   "due": "2026-12-15",
   "initiatives": [],
   "objectives": [
    "O1",
    "O2",
    "O3",
    "O4",
    "O5",
    "O6"
   ]
  },
  {
   "code": "D-02",
   "title": "Caminho para o O1 sem API oficial do WhatsApp (política da Meta proíbe serviços políticos): envio assistido pelo app (T50), e-mail, convite de agenda e ligação, ou outra opção",
   "owner": "José",
   "due": "2026-12-15",
   "initiatives": [
    "T41",
    "T42",
    "T43",
    "T44",
    "T45",
    "T46",
    "T47",
    "T48",
    "T50"
   ],
   "objectives": [
    "O1"
   ]
  },
  {
   "code": "D-03",
   "title": "Bônus de comparecimento: qual entregar (sempre conteúdo)",
   "owner": "José",
   "due": "2026-12-20",
   "initiatives": [
    "T46"
   ],
   "objectives": []
  },
  {
   "code": "D-04",
   "title": "Dono da newsletter: quem escreve e quem revisa",
   "owner": "José",
   "due": "2026-12-20",
   "initiatives": [
    "T29"
   ],
   "objectives": []
  },
  {
   "code": "D-05",
   "title": "Essencial: R$ 600 ou R$ 700 por mês; corte de 25 ou 30 mil habitantes",
   "owner": "José",
   "due": "2027-04-15",
   "initiatives": [
    "T23"
   ],
   "objectives": []
  },
  {
   "code": "D-06",
   "title": "Dados das 7 públicas: valor, mês provável e forma de pagamento",
   "owner": "José",
   "due": "2026-12-20",
   "initiatives": [
    "T17"
   ],
   "objectives": []
  },
  {
   "code": "D-07",
   "title": "Confirmar status: indicação, relatório de quinta, Pix Automático, prazo de ativação, lista de clientes na Meta",
   "owner": "José",
   "due": "2026-12-20",
   "initiatives": [
    "T06",
    "T36",
    "T37",
    "T38",
    "T15"
   ],
   "objectives": []
  },
  {
   "code": "D-08",
   "title": "O produto da Politizai para gabinetes usa a API oficial do WhatsApp? Se usar, avaliar o risco com a mesma política da Meta",
   "owner": "José",
   "due": "2026-12-20",
   "initiatives": [],
   "objectives": [
    "O1"
   ]
  }
 ],
 "risks": [
  {
   "code": "R1",
   "title": "Comparecimento continua em 38%",
   "objectives": [
    "O1",
    "O2"
   ],
   "severity": "ALTA",
   "mitigation": "Conversão como prioridade 2; segurar a contratação pelo gatilho"
  },
  {
   "code": "R2",
   "title": "API oficial do WhatsApp proibida para serviços políticos (política da Meta de 23/09/2026)",
   "objectives": [
    "O1"
   ],
   "severity": "ALTA",
   "mitigation": "Decisão D-02; envio assistido pelo app, e-mail, agenda e ligação; nada de API não oficial"
  },
  {
   "code": "R3",
   "title": "Dev sobrecarregado em janeiro",
   "objectives": [
    "O1",
    "O2"
   ],
   "severity": "MEDIA",
   "mitigation": "Conversão antes do quiz e do VSL"
  },
  {
   "code": "R4",
   "title": "Vantagem indevida a agente público (escada ou bônus)",
   "objectives": [
    "O3",
    "O1"
   ],
   "severity": "ALTA",
   "mitigation": "Bônus só em conteúdo; nenhuma comissão para político ou servidor; parecer jurídico"
  },
  {
   "code": "R5",
   "title": "Envio sem consentimento (LGPD e regras da Meta)",
   "objectives": [
    "O1",
    "O4"
   ],
   "severity": "MEDIA",
   "mitigation": "Consentimento no formulário, botão de sair, volume aos poucos"
  },
  {
   "code": "R6",
   "title": "Público dos políticos cansa",
   "objectives": [
    "O2"
   ],
   "severity": "MEDIA",
   "mitigation": "O3, O4 e Essencial abrem outros públicos já no 1º semestre"
  },
  {
   "code": "R7",
   "title": "Setor público demora",
   "objectives": [
    "O3"
   ],
   "severity": "MEDIA",
   "mitigation": "Fora do caixa do MAPA até assinar"
  }
 ],
 "triggers": [
  {
   "code": "G1",
   "front": "Contratação",
   "accelerate": "CAC até R$ 1.800, comparecimento ≥ 45% e vendedor novo com ≥ 4 vendas no 2º mês",
   "hold": "2 desses fora por 2 meses",
   "kpis": [
    "K03",
    "K01"
   ],
   "state": "SEM_BASE",
   "stateNote": "Ainda não avaliado."
  },
  {
   "code": "G2",
   "front": "Anúncio",
   "accelerate": "CPL até R$ 35 e > 60% de gabinetes novos",
   "hold": "CPL acima de R$ 40 ou público cansando",
   "kpis": [
    "K07",
    "K08"
   ],
   "state": "SEM_BASE",
   "stateNote": "Ainda não avaliado."
  },
  {
   "code": "G3",
   "front": "Conversão (mensagens, disparos, remarketing)",
   "accelerate": "Reuniões de lead parado mais baratas que as do F1",
   "hold": "Muitos bloqueios ou reclamações",
   "kpis": [
    "K01"
   ],
   "state": "SEM_BASE",
   "stateNote": "Ainda não avaliado."
  },
  {
   "code": "G4",
   "front": "Setor público",
   "accelerate": "Ciclo até 90 dias; 1 contrato a cada 10 apresentações",
   "hold": "Ciclo acima de 120 dias",
   "kpis": [
    "K11"
   ],
   "state": "SEM_BASE",
   "stateNote": "Ainda não avaliado."
  },
  {
   "code": "G5",
   "front": "Essencial",
   "accelerate": "CAC até R$ 1.251, fechamento ≥ 15%, cancelamento até 1% ao mês",
   "hold": "Cliente do plano completo trocando para o Essencial",
   "kpis": [],
   "state": "SEM_BASE",
   "stateNote": "Ainda não avaliado."
  },
  {
   "code": "G6",
   "front": "Eleição 2028",
   "accelerate": "Parecer jurídico favorável",
   "hold": "Parecer desfavorável",
   "kpis": [
    "K16"
   ],
   "state": "SEM_BASE",
   "stateNote": "Ainda não avaliado."
  }
 ],
 "growthPlanKey": "mapa-s1-2027",
 "areas": [
  {
   "code": "AQUISICAO",
   "label": "Aquisição",
   "color": "#2563eb"
  },
  {
   "code": "PUBLICO_ALVO",
   "label": "Público-alvo",
   "color": "#0d9488"
  },
  {
   "code": "SETOR_PUBLICO",
   "label": "Setor público",
   "color": "#7c3aed"
  },
  {
   "code": "ESTEIRA",
   "label": "Esteira de produtos",
   "color": "#0891b2"
  },
  {
   "code": "CONTEUDO",
   "label": "Conteúdo",
   "color": "#ea580c"
  },
  {
   "code": "MARKETEIROS",
   "label": "Marketeiros",
   "color": "#be123c"
  },
  {
   "code": "CLIENTES",
   "label": "Clientes",
   "color": "#16a34a"
  },
  {
   "code": "WHATSAPP_CONVERSAO",
   "label": "WhatsApp e conversão",
   "color": "#ca8a04"
  }
 ]
}$roadmap_json$::jsonb, 1, 'roadmap-2027:v1');
END
$seed$;
