# 09 · Kanban, calendário e painel de gestão

## Dependências

Aceite da etapa 02. O painel completo depende de 06 e 07.

## Escopo e integração

Mesmos dados e filtros do quadro, trocando só a visão (persistida por usuário).

- **Kanban:** colunas por fase, cartão = cliente com dono, próximo passo, prazo e saúde. Arrastar entre colunas pede motivo e grava mudança manual de fase.
- **Calendário:** itens por prazo (mês e semana), cor por tipo. Clicar abre a ficha. Mostra D0 e renovações como marcos.
- **Painel** (gestor):

| Métrica | Definição |
| --- | --- |
| Venda → integração | Dias entre V0 e `integratedAt` (mediana do mês) |
| Integração → primeira semana ativa | Dias entre D0 e a primeira semana com uso em 3 dias ou mais |
| Clientes por fase e saúde | Contagem atual |
| Itens em dia | % de itens concluídos até o prazo nas últimas 4 semanas, por dono |
| Pendências do cliente | Abertas e idade média |
| Demandas | Abertas, vencidas e tempo médio de resposta por prioridade |
| Relatórios | % enviados até sexta 17h e % abertos |
| Uso | Clientes ativos em 7 dias / total |
| Renovações | Próximos 90 dias, com saúde |

Usar os componentes de gráfico existentes. Denominador zero aparece como "sem base", nunca 0%.

## Contratos e permissões

Painel com `relationship.read` em escopo workspace. Dono vê só a própria carteira.

## Cenários e aceite

- [ ] As três visões mostram o mesmo número de clientes com o mesmo filtro.
- [ ] Métricas conferidas contra consulta SQL em produção para um mês.

## Migração, reversão e verificação em produção

Sem migration. Reversão: esconder as abas.
