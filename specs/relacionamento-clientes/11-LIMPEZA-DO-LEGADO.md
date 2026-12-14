# 11 · Limpeza dos módulos antigos

## Dependências

Etapas 02 e 03 em produção há pelo menos 30 dias, sem uso das rotas antigas nos logs.

## Escopo e integração

Remover, nesta ordem, com um commit por passo:

1. **Fechamento de venda:** tirar o handoff antigo de `sale-completion-service.ts` (`createOnboardingService`, exigência de modelo de onboarding publicado). O campo `onboardingOwnerMemberId` passa a alimentar só o Relacionamento. Ajustar a mensagem e o teste do fechamento.
2. **Telas e APIs:** `src/app/{onboarding,customer-success,customer-service,farmer}` (manter só os redirects 308) e `src/app/api/{onboarding,customer-success,customer-service,farmer}`.
3. **Módulos:** `src/modules/{onboarding,customer-success,customer-service,farmer}`, depois de remover as referências em `copilot-context.ts`, `copilot-record-search.ts` e seeds de demonstração. `lifecycle` **fica**: é usado por leads, contas e oportunidades.
4. **Permissões:** retirar `onboarding.*`, `customer_success.*`, `customer_service.*` e `farmer.*` de `permission-keys.ts` e dos perfis, com migration que remove as atribuições.
5. **Tabelas:** migration que remove `onboarding_*`, `delivery_plans`, `customer_handoffs`, `customer_portfolio_assignments`, `customer_health_*`, `customer_success_*`, `customer_requests*`, `customer_survey_*`, `customer_service_*` e `renewals*`, depois de reconferir em produção que estão vazias e sem chave estrangeira apontando para elas.

## Contratos e permissões

Antes do passo 5, a migration falha de propósito (`RAISE`) se alguma tabela tiver linhas.

## Cenários e aceite

- [ ] `tsc`, ESLint, testes unitários e de integração passam sem os módulos.
- [ ] Fechamento de venda segue criando a linha do Relacionamento.
- [ ] Busca no código sem referências restantes aos módulos removidos.

## Migração, reversão e verificação em produção

Dry-run com ROLLBACK. Backup lógico (`pg_dump` das tabelas, mesmo vazias) antes do drop. Reversão até o passo 4: voltar o commit. Depois do passo 5, recriar pelas migrations antigas.
