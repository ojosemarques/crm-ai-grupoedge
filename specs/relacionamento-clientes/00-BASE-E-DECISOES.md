# 00 · Base, decisões e segurança

## Dependências

Nenhuma.

## Escopo e integração

Fixar o ponto de partida antes de escrever código.

- Registrar o SHA da `main`, o Worker `grupo-edge-crm`, o domínio `crm.edgegrupo.com` e os bindings e secrets existentes, sem expor valores.
- Inventariar em produção, só leitura: contas com venda ganha, contratos e datas de fim, donos possíveis, registros nas tabelas antigas (`onboarding_*`, `customer_success_*`, `customer_health_*`, `customer_requests`, `customer_survey_*`, `renewals`). Em 14/12/2026 eram 14 vendas ganhas e zero registros nas tabelas antigas.
- Mapear quem usa os módulos antigos:
  - Rotas `src/app/{onboarding,customer-success,customer-service,farmer}` e `src/app/api/{onboarding,customer-success,customer-service,farmer}`.
  - `sale-completion-service.ts` (campo `onboardingOwnerMemberId` e handoff).
  - `copilot-context.ts` e `copilot-record-search.ts`.
  - Permissões em `permission-keys.ts` (`onboarding.*`, `customer_success.*`, `customer_service.*`, `farmer.*`).
  - Menu em `src/components/layout/app-shell.tsx`.
- Fechar as decisões D1 a D7 do README com o Matheus e um sócio.

## Contratos e permissões

Novas chaves em `permission-keys.ts`:

| Chave | Quem tem |
| --- | --- |
| `relationship.read` | Dono de conta, gestor, administrador. Escopo OWN (só os clientes que ele é dono) ou workspace (gestor). |
| `relationship.manage` | Criar e editar atividades, comentar, mudar fase e saúde. |
| `relationship.templates.manage` | Editar templates (gestor e administrador). |
| `relationship.financial.read` | Ver MRR e pagamentos na linha (sócio e gestor). Sem ela, a coluna MRR fica oculta. |

## Cenários e aceite

- [ ] Inventário registrado neste arquivo com SHA e data.
- [ ] Decisões D1 a D7 respondidas no README.
- [ ] Baseline dos testes de fechamento de venda, contas e menu rodado e anotado, para comparar depois.

## Migração, reversão e verificação em produção

Sem migração. Produção apenas em leitura.
