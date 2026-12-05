# Metas e Forecasting

**Metas** (`/financeiro/metas`) e **Forecasting** (`/financeiro/forecasting`) são telas próprias, com itens separados no menu lateral do Financeiro, fora das abas do Financeiro. O endereço antigo `/financeiro/metas-forecasting` redireciona. As duas telas comparam o plano de crescimento aprovado (o "MAPA") com o realizado do CRM e projeta o semestre. Não altera **Métricas Metas**, as metas por pessoa nem as regras de comissão.

## Telas

- **Metas**: cabeçalho do plano (versão, status, ritmo de dias úteis), seletor de mês e 6 cartões (contratos novos, valor vendido, total que entra, lucro, caixa no fim do mês, CAC). Abaixo vêm o funil (com a coorte de Marketing › Aquisição em cinza) e as tabelas de receitas, custos, resultado e time. Depois o semestre num relance, a edição do rascunho, o mapeamento de custos e o histórico.
- **Forecasting**: veredito do semestre e 4 gráficos (caixa, contratos, custos empilhados, funil semestral). Também a tabela plano/realizado/projeção/desvio por linha, "Onde mexer" e os snapshots (congelar e comparar).

## Modelo

| Tabela | Conteúdo |
|---|---|
| `growth_plans` | Plano versionado (`key` + `version`), status `DRAFT` → `PUBLISHED` → `RETIRED`, `revision` para trava otimista, `idempotencyKey`. |
| `growth_plan_assumptions` | Premissas tipadas (`BPS`, `CENTS`, `INTEGER`, `DECIMAL_STRING`) e estado de abertura (caixa, clientes, base de MRR, parcelas da base). |
| `growth_plan_months` | Metas mensais (dinheiro em centavos `BIGINT`), dias úteis e feriados. |
| `growth_plan_headcount` / `growth_plan_salary_table` | Time planejado por mês e tabela de salários. |
| `growth_plan_cost_mappings` | Categoria do Financeiro → linha de custo do plano (por workspace; `confirmedAt` nulo = sugestão). |
| `growth_plan_events` | Histórico append-only (criação, revisão, recálculo, publicação, nova versão, substituição, retirada). |
| `growth_plan_month_actual_overrides` | Ajuste manual do time realizado, append-only e auditado. |
| `growth_forecast_snapshots` | Fotografias imutáveis do forecast (manual ou automática). |

Triggers no banco impedem alterar um plano publicado ou suas metas, premissas e time. Também tornam eventos, ajustes e snapshots append-only. Toda consulta filtra por `workspaceId`, e as FKs são compostas `[workspaceId, id]`.

## Motor

`src/modules/growth-plan/domain/growth-plan-engine.ts` é puro e reproduz a seção 7.3 do MAPA com diferença máxima de R$ 1,00 (teste `growth-plan-engine.test.ts`). Regras:

- **Contratos:** vendedores prontos × 4,5 reuniões/dia × dias úteis × 12,3% + 5 por vendedor novo no 1º mês. O funil é derivado de trás para frente.
- **Mídia:** leads brutos × CPL.
- **Atendimento:** ⌈(clientes ativos − 40) / 60⌉.
- **Folha:** paga no mês seguinte.
- **Comissões:** 35/30/35% nas folhas S+1/S+2/S+3.
- **Impostos:** 6% do que entra.
- **IA:** R$ 37 por cliente ativo.
- **Pró-labore:** pago quando o lucro do mês é de R$ 30 mil ou mais.

## Realizado (mesmas fontes das telas)

| Linha | Fonte |
|---|---|
| Leads, agendados, realizados, contratos, valor vendido | Trabalho › Anúncios (mesma contagem do dashboard de Anúncios). Coorte de Marketing › Aquisição em cinza. |
| Entrada | Pagamentos das faturas dos contratos ganhos no mês. |
| Total que entra, caixa no fim do mês | Financeiro › Fluxo de Caixa. |
| Parcelas | Total que entra − entrada. |
| Comissões | Comissões pagas no Financeiro. |
| Custos | Despesas liquidadas agrupadas pelo mapeamento de categorias. O que não está mapeado aparece em "Sem linha no plano", fora do total. |
| Gasto de mídia | Fatos de mídia confirmados. Sem fatos, usa a categoria mapeada em Anúncios. |
| MRR e clientes ativos | Livro de receita (`revenue_movements`). |
| Time | Gestão de equipe (funções CLOSER, SDR, SUPPORT) ou ajuste manual. |

Estados: `VALUE`, `ZERO`, `NO_DENOMINATOR` ("Sem base"), `PARTIAL` ("parcial"), `NOT_APPLICABLE` e `NOT_AVAILABLE` ("Indisponível", com o motivo no tooltip). Nunca se mostra zero quando o dado não existe.

O status compara com a meta cheia nos meses fechados. No mês corrente, compara com a meta proporcional aos dias úteis decorridos. Volume: verde a partir de 100% e amarelo a partir de 80%. Custo: verde até 100% e amarelo até 120%.

## Forecast

- Nada anterior ao 1º mês do plano entra no forecast: antes dele a projeção é o próprio plano (sem realizado, taxas reais, time realizado nem parcelas do CRM), e a tela avisa quando o plano começa.
- Meses fechados usam o realizado.
- O mês corrente usa realizado ÷ dias úteis decorridos × dias úteis do mês.
- Meses futuros usam o motor com as taxas reais dos 2 últimos meses fechados dentro do plano. Taxa sem base mantém a premissa.
- O time é o realizado do mês corrente do plano mais as contratações planejadas.
- As parcelas da base vêm do A Pagar / Receber do CRM.

O veredito pega o pior entre contratos novos, total que entra e caixa no fim do semestre:

- **Dentro do plano:** ≥ 100%.
- **Atenção:** ≥ 90%.
- **Fora do plano:** < 90%.

O worker `growth-forecast-snapshot` congela um snapshot automático no 1º dia útil de cada mês do plano (nunca antes do 1º mês). A chave idempotente é `planId:auto:YYYY-MM`.

## Permissões

| Papel | `growthplan.read` | `growthplan.manage` | `growthplan.publish` |
|---|---|---|---|
| Administrador | ✓ | ✓ | ✓ |
| Gestor comercial | ✓ | ✓ | — |
| Visualizador | ✓ | — | — |
| SDR / Closer | — | — | — |

O mapeamento de custos também exige `finance.manage`. Os valores de custo realizados exigem `finance.read`. Sem essa permissão, eles aparecem como "Indisponível".

## API

- `GET /api/growth-plan?plan=&month=YYYY-MM&version=`: plano, metas, realizado do mês e semestre.
- `GET /api/growth-plan/forecast?plan=&version=`: forecast, taxas reais e snapshots.
- `POST /api/growth-plan`: aceita as ações `CREATE_DRAFT`, `UPDATE_DRAFT`, `RECALCULATE_TARGETS`, `PUBLISH`, `NEW_VERSION`, `RETIRE`, `UPDATE_COST_MAPPING`, `SET_ACTUAL_OVERRIDE` e `FREEZE_FORECAST`. Toda ação leva `idempotencyKey`. As que alteram o plano levam `expectedRevision`. Publicar, versionar e retirar exigem `reason`.

Ferramentas MCP (somente leitura): `consultar_metas_forecasting` e `consultar_forecast_semestral`.

## Seed

O plano **MAPA S1 2027** v1 é publicado pela migration `20261205190100_growth_plan_mapa_s1_2027_seed` (idempotencyKey `mapa-s1-2027:v1`, workspace `politizai`). O mesmo SQL roda com `pnpm growth-plan:seed` (`--print` só imprime). Ele também sugere o mapeamento de custos (mídia, escritório, ferramentas, tributos) sem confirmar; o usuário confirma na tela.
