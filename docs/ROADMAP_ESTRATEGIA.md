# Estratégia (roadmap)

**Estratégia** (`/financeiro/estrategia`) é o mapa vivo da estratégia da Politizai. Não aparece no menu lateral (ocultado em 07/12/2026); a tela continua acessível pela URL. Reúne objetivos, metas (KPIs), iniciativas, marcos, decisões, riscos e gatilhos. Os dados são os mesmos em todas as visões. O roadmap continua editável depois de aprovado: toda escrita vira evento, e o cabeçalho mostra quantas mudanças houve desde a aprovação.

O seed é o **Roadmap Politizai 2027 v3** (rascunho do COO de 07/12/2026, `roadmap-2027:v1`): 6 objetivos, 16 KPIs, 51 iniciativas, 6 marcos, 8 decisões, 7 riscos e 6 gatilhos. Ele nasce em **rascunho** e só vira oficial quando o José aprova.

## Visões

| Rota | O que mostra |
|---|---|
| `/financeiro/estrategia` | **Mapa**. Mostra a faixa "onde estávamos → onde estamos → metas" com os 6 KPIs em destaque (K01, K03, K05, K06, K09, K12) e os cartões dos objetivos (anel de progresso, mini barras dos KPIs, saúde e próximo marco). Traz também o foco da semana, a lista "Correr atrás", a contagem regressiva do próximo marco, a rosca de status, área × status, o burn-up e o funil do mês contra o MAPA. |
| `/financeiro/estrategia/iniciativas` | Tem três formatos: **Quadro** (objetivo × Agora/Próximo/Depois, com arrastar e soltar), **Tabela** (`?view=tabela`, com filtros, ordenação, edição na linha e CSV) e **Quadro de status** (`?view=status`, área × status). Tirar uma iniciativa do Agora pede confirmação. |
| `/financeiro/estrategia/linha-do-tempo` | Gantt por objetivo, recolhível. Arrastar a barra move as datas e puxar as pontas muda início ou fim. Mostra as faixas dos horizontes, a linha de hoje e os marcos (◆). Caminho crítico tem borda vermelha e bloqueado aparece hachurado. Zoom por mês ou trimestre, com uma raia "Sem data" no fim. |
| `/financeiro/estrategia/metas` | Marcos com critérios e "Revisar marco", KPIs por objetivo (realizado × meta do mês × meta final × linha de base) com "Lançar leitura", o quadrante impacto × esforço e os gatilhos com estado manual. |
| `/financeiro/estrategia/decisoes` | Decisões em kanban (Aberta / Decidida / Cancelada, com as atrasadas em vermelho). "Decidir" registra o resultado e pode mudar o status e o horizonte das iniciativas ligadas. Também a matriz de riscos 3×3 e a lista de riscos. |

`?item=T17` (ou K09, M1, D-02, R3, G1, O2) abre o drawer do item em qualquer visão. O drawer traz os detalhes, a edição, os vínculos, as tarefas (ordenáveis; com tarefas, o progresso é calculado por elas), os check-ins e o histórico com o antes → depois de cada campo.

No cabeçalho ficam:

- **Aprovar** (`roadmap.approve`): gera um snapshot `APROVACAO`.
- **Congelar snapshot** e **Comparar** com qualquer snapshot.
- **Exportar PDF** (impressão com CSS próprio) e **Exportar JSON** (`/api/roadmap/export`).
- **Importar JSON** (`roadmap.approve`): cria uma nova versão em rascunho e não mexe na atual.
- O seletor de versão.

## Regras

**Saúde da iniciativa** (`roadmap-rules.ts › initiativeHealth`):

- 🔴 **Correr atrás**, em qualquer um destes casos:
  - bloqueada;
  - rodando sem resultado;
  - passou do fim (exceto Rodando);
  - KPI ligado vermelho;
  - no Agora sem responsável;
  - no Agora, já começou e está há mais de 14 dias sem check-in (antes do primeiro check-in vale a data de criação).
- 🟡 **Atenção**, em qualquer um destes casos:
  - termina em até 14 dias com menos de 70% feito;
  - status "Confirmar";
  - KPI amarelo;
  - dependência não entregue;
  - bloqueio anotado.
- 🟢 **No caminho**: os demais casos, e também as pausadas de propósito.
- ⚪ **Sem prazo**: no horizonte Depois e ainda sem datas.
- ✔ **Encerrada**: concluída ou descartada.

**Progresso:**

- Concluída e Rodando contam 100%.
- Com tarefas, o progresso é feitas ÷ total. Sem tarefas, vale o progresso manual.
- Objetivo: média ponderada por prioridade (peso 6 − prioridade). Descartadas ficam fora da conta.

**KPI:**

- Meta esperada hoje: proporcional ao tempo entre a linha de base e a data da meta.
- Cor: verde ≥ 100% do esperado, amarelo ≥ 80%, vermelho abaixo.
- Para KPIs "quanto menor, melhor" a razão é invertida.
- **Indisponível nunca vira zero.** Sem leitura, a meta não é avaliada.

**Foco da semana:** até 7 iniciativas do Agora, sem as concluídas, descartadas e pausadas. A ordem é: crítico, depois prioridade, depois fim.

**Marcos:** critério ligado a KPI se avalia sozinho quando o KPI tem valor. Os outros valem pela marcação da revisão.

## Fontes dos KPIs

| Fonte | Como lê |
|---|---|
| `GROWTH_PLAN_LINE` | Realizado do CRM para a linha do MAPA publicado (ex.: `newContracts`, `mrrCents`), lido pelo mesmo leitor da tela Metas. Por padrão é o mês corrente. `PLAN_TO_DATE` soma desde o 1º mês do MAPA (K05). Antes do MAPA começar, mostra "—". |
| `GROWTH_PLAN_RATIO` | Razão `a/b` entre linhas do MAPA. **K03 (CAC) = `adSpendCents/newContracts`**, porque o MAPA não tem uma linha "CAC". |
| `INTEGRATED_METRIC` | Indicador do catálogo integrado. **K01 (comparecimento) = realizadas ÷ agendadas.** Não é o show rate do catálogo, que divide por realizadas + no-show (o tooltip explica). |
| `MANUAL` | Última leitura lançada. Leituras são append-only: para corrigir, lance outra. |

Ajustes do seed que não estão no Anexo A (todos editáveis na tela):

- K03 como razão;
- K05 desde o início do MAPA;
- datas das linhas de base;
- critérios de marco ligados ao KPI correspondente;
- vínculos iniciativa → KPI;
- dependências T42, T43, T44 e T49 → T41 (WhatsApp oficial);
- decisões → iniciativas (D-02 trava T41–T48 e T50);
- gatilhos começando em "Sem base".

## Modelo

São 22 tabelas `roadmap_*`, todas com `workspaceId` e FKs compostas `[workspaceId, id]`:

- `roadmaps`, versionado por `key` + `version`, com status `DRAFT` → `APPROVED` → `RETIRED`, `revision` para trava otimista e `idempotencyKey`;
- horizontes, áreas, objetivos, KPIs (+ metas mensais e leituras), iniciativas (+ KPIs, dependências e tarefas), marcos (+ critérios), decisões (+ vínculos), riscos (+ objetivos) e gatilhos (+ KPIs);
- check-ins, eventos e snapshots.

No banco:

- Nada se apaga: as entidades editáveis têm `archivedAt`, e um trigger rejeita `DELETE`.
- Eventos, check-ins, leituras e snapshots são append-only: um trigger rejeita `UPDATE` e `DELETE`, e o runtime só tem `SELECT, INSERT` nessas tabelas.
- `CHECK`s cobrem os enums, as cores, "bloqueado exige motivo", prioridade 1–5 e impacto/esforço entre 0 e 1.
- A função `roadmap_import_document(workspace, actor, jsonb, version, idempotencyKey)` cria uma versão inteira a partir do documento. O seed e o "Importar JSON" usam a mesma função.

## Escrita

`POST /api/roadmap` recebe um comando com `idempotencyKey`, `roadmapId` e `expectedRevision`:

- `UPDATE`, `CREATE`, `ARCHIVE`, `SET_LINKS`, `REORDER_TASKS`;
- `CHECKIN`, `ADD_READING`, `REVIEW_MILESTONE`, `DECIDE`, `SET_TRIGGER_STATE`;
- `APPROVE`, `SNAPSHOT`, `IMPORT`.

Cada comando:

1. Roda numa transação com lock por roadmap.
2. Repete o resultado se a chave já foi usada.
3. Devolve 409 `ROADMAP_REVISION_CONFLICT` se outra pessoa salvou antes. A tela avisa e recarrega.
4. Grava um evento por mudança, com o antes → depois.
5. Sobe a `revision` e registra a auditoria.

## Permissões

| Chave | Papéis |
|---|---|
| `roadmap.read` | administrador, gestor comercial, visualizador, closer, SDR |
| `roadmap.manage` | administrador, gestor comercial |
| `roadmap.approve` | administrador (aprovar e importar) |

## Rotina, MCP e comandos

- **Snapshot mensal automático:** o worker `roadmap-snapshot` congela um snapshot `AUTO_MENSAL` por roadmap a partir do 1º dia útil do mês (chave `roadmapId:auto:AAAA-MM`, uma vez por mês).
- **MCP (somente leitura):** `consultar_roadmap`, `listar_iniciativas_roadmap`, `detalhar_iniciativa_roadmap` e `consultar_marcos_roadmap` (veja `CRM_MCP.md`).
- **Comandos:**
  - `pnpm roadmap:seed [--workspace=politizai] [--print]` aplica (ou imprime) o mesmo SQL da migration `20261207120100_roadmap_2027_seed`, que é idempotente.
  - Se o documento do seed mudar, regenere a migration com `buildRoadmapSeedSql()`. O teste `roadmap-seed.test.ts` acusa a diferença.
- **Testes:**
  - `src/modules/roadmap/**/*.test.ts` (regras, seed, permissões);
  - `pnpm test:integration tests/integration/roadmap.integration.test.ts`;
  - `pnpm test:e2e tests/e2e/roadmap.spec.ts`.

Fora do escopo: WhatsApp, regras automáticas de gatilho, notificações e Notion.
