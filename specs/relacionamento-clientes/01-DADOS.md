# 01 · Dados, serviço e carga dos clientes atuais

## Dependências

Aceite da etapa 00.

## Escopo e integração

Novo módulo `src/modules/relationship` (`domain`, `application`, `ui`) e migrations **aditivas** em `prisma/schema.prisma`. Nenhuma tabela existente muda, exceto relações novas e opcionais.

### Modelo

**`ClientRelationship`**: a linha do quadro. Uma por conta ativa como cliente.

| Campo | Observação |
| --- | --- |
| `accountId` | Único por workspace. É a conta de `Clientes e empresas`. |
| `opportunityId`, `contractId` | Venda e contrato de origem. Opcionais na carga histórica. |
| `ownerMemberId` | Dono da conta (CS). |
| `sellerMemberId` | Vendedor que fechou, para envolvê-lo quando travar. |
| `phase` | `WELCOME`, `INTEGRATION`, `ADOPTION`, `ONGOING`, `RENEWAL`, `PAUSED`, `ENDED`. |
| `stepLabel` | Etapa atual dentro da fase (coluna "Etapa/Nível"). É derivada da primeira atividade obrigatória em aberto, com edição manual permitida. |
| `saleAt` (V0) | Data da venda. |
| `integrationAt` (D0) | Data marcada da integração. Nula até ser agendada. |
| `integratedAt` | Quando a integração foi concluída de fato. |
| `renewalAt` | Ver decisão D6. |
| `health` | `HEALTHY`, `ATTENTION`, `RISK`, `UNKNOWN`. |
| `healthReviewedAt`, `healthNote` | Confirmação semanal pelo dono. |
| `appAccountRef` | Id da conta no app Politizai, para ligar com o uso (etapa 06). |
| `whatsappGroupName` | Nome do grupo, para busca. Sem telefone. |
| `nextItemId`, `nextItemDueAt` | Projeção do próximo passo, atualizada na mesma transação de qualquer mudança. |
| `openClientPendingCount` | Pendências do cliente (itens *Pedir ao cliente* em aberto). |
| `revision` | Controle de concorrência otimista. |

**`RelationshipItem`**: os subitens (atividade, pedido, reunião, entrega, demanda).

| Campo | Observação |
| --- | --- |
| `relationshipId`, `phase` | Fase a que pertence. |
| `kind` | `DO` (nós fazemos), `ASK_CLIENT` (pedir/cobrar do cliente), `MEETING`, `DELIVERY` (ex.: relatório), `DEMAND` (pedido que surgiu do cliente; etapa 05). |
| `title`, `description`, `checklist` (JSON curto) | |
| `assigneeMemberId` | Dono. Em `ASK_CLIENT` é quem cobra. |
| `dueAt`, `status` | `OPEN`, `IN_PROGRESS`, `WAITING_CLIENT`, `DONE`, `SKIPPED`, `CANCELLED`. "Atrasado" é calculado (aberto com prazo vencido), não gravado. |
| `required` | Conta para o avanço de fase. |
| `templateItemKey`, `recurrenceKey` | Origem no template e chave da recorrência (idempotência). |
| `completedAt`, `completedByMemberId`, `result` | |
| `messageTemplate` | Texto pronto para WhatsApp, com variáveis (`{cliente}`, `{data_integracao}`…). |
| `position` | |

**`RelationshipUpdate`**: o histórico. Tipos: `COMMENT`, `WHATSAPP_SUMMARY`, `MEETING_NOTE`, `FORM_RESPONSE`, `SYSTEM` (mudanças de fase e saúde). Guarda autor, texto em markdown e uma referência opcional (item, reunião do Fathom, resposta de formulário). Só aceita inclusão: correção é uma nova linha.

**`RelationshipTemplate`**, **`RelationshipTemplateVersion`**, **`RelationshipTemplateItem`**: templates por fase, publicados com versão. Cada item tem `phase`, `kind`, `title`, `anchor` (`SALE`, `INTEGRATION` ou `RENEWAL`), `offsetDays` (pode ser negativo), `required`, `defaultAssignee` (`OWNER` ou `SELLER`), `recurrence` (`NONE`, `WEEKLY:FRI`, `EVERY_15_DAYS`, `MONTHLY`) e `messageTemplate`.

**`RelationshipEvent`**: auditoria, com sequência por relacionamento e chave idempotente, no padrão de `OnboardingEvent`.

### Serviço

`RelationshipService` concentra tudo o que grava:

- `create`, `assignOwner`, `setIntegrationDate`, `markIntegrated`, `changePhase`, `setHealth`
- `addItem`, `updateItem`, `completeItem`, `reopenItem`
- `addUpdate`
- `recomputeProjection` (próximo passo, progresso e pendências, na mesma transação)

Leitura paginada e filtrada por dono, fase, saúde, atraso e busca, com escopo aplicado **antes** de paginar.

### Carga dos clientes atuais

Script `relationship-backfill` idempotente, rodado na mão com prévia:

1. Para cada conta com venda ganha e sem `ClientRelationship`, sugerir fase pela idade da venda e pelo uso no app, quando disponível. Sem uso: `WELCOME`. Venda com mais de 30 dias e uso ativo: `ONGOING`.
2. Gerar uma prévia (CSV restrito) para o Matheus confirmar fase, dono e D0 de cada cliente.
3. Aplicar a prévia confirmada, criando as atividades da fase pelo template (depois da etapa 03) ou só a linha (antes dela).

## Contratos e permissões

Valores, datas em `Timestamptz` e fuso do workspace (`America/Sao_Paulo`). Chaves estrangeiras compostas com `workspaceId`. Grants para `crm_politizai_runtime` dentro da migration. Escopo OWN verificado no servidor: id de outro dono ou de outro workspace retorna 404.

## Cenários e aceite

- [ ] Migration roda em banco vazio e em cópia representativa. O app atual funciona sem mudança.
- [ ] Serviço: criar, concluir, reabrir e mudar fase, com projeção correta, concorrência (`revision`) e replay idempotente.
- [ ] Dono A não lê nem altera cliente do dono B. Gestor lê todos.
- [ ] Carga gera a prévia sem gravar e, ao aplicar duas vezes, não duplica.

## Migração, reversão e verificação em produção

Dry-run com ROLLBACK, depois aplicar pela rotina de produção (registro em `_prisma_migrations`). Reversão: desligar a permissão `relationship.read` e voltar o app. As tabelas novas ficam, vazias ou não, sem afetar o resto.
