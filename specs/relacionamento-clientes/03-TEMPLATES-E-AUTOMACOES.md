# 03 · Templates por fase e automações

## Dependências

Aceite da etapa 02.

## Escopo e integração

### Tela de templates

Dentro de `/relacionamento/templates` (permissão `relationship.templates.manage`): editar os itens de cada fase, salvar rascunho e publicar nova versão. Clientes em andamento mantêm a versão com que começaram. A opção "Aplicar itens novos aos clientes em andamento" é explícita e mostra prévia.

### Template inicial (rascunho para o Matheus ajustar)

V0 = venda ganha. D0 = data da integração. R = data de renovação. Dono padrão: dono da conta, salvo indicação.

**Boas-vindas** (âncora V0)

| Prazo | Tipo | Item |
| --- | --- | --- |
| V0 | Fazer | Criar o grupo de WhatsApp com o cliente, o vendedor e o CS (dono: vendedor) |
| V0 | Fazer | Enviar a mensagem de boas-vindas no grupo (texto pronto) |
| V0 | Fazer | Enviar o formulário de onboarding (link gerado na etapa 04) |
| V+2 | Pedir ao cliente | Responder o formulário (1º lembrete) |
| V+4 | Pedir ao cliente | Responder o formulário (2º lembrete; se não responder, avisar o vendedor) |
| V+3 | Pedir ao cliente | Agendar a data da integração (link de agenda) |
| D-1 | Fazer | Revisar as respostas do formulário e preparar a conta |
| D-1 | Fazer | Confirmar a call de integração no grupo |

**Integração** (âncora D0)

| Prazo | Tipo | Item |
| --- | --- | --- |
| D0 | Reunião | Call de integração |
| D0 | Fazer | Criar a conta do cliente no app com ele em call |
| D0 | Fazer | Apresentar o sistema e o uso e definir quem usa no dia a dia |
| D0 | Fazer | Registrar o plano 30/60/90 (o que esperar e metas) |
| D+1 | Fazer | Enviar no grupo o resumo da integração, materiais e próximos passos |

**Adoção** (âncora D0)

| Prazo | Tipo | Item |
| --- | --- | --- |
| D+2 | Fazer | Conferir o primeiro acesso da equipe no app |
| D+3 | Pedir ao cliente | Fazer a primeira tarefa real no app (ex.: cadastrar demandas) |
| D+7 | Fazer | Conferir a primeira semana (uso em pelo menos 3 dias) |
| D+7 | Reunião | Primeiro acompanhamento (15 min) |
| D+14 | Fazer | Treino de reforço para quem não está usando |
| D+30 | Reunião | Reunião de 30 dias: resultado comparado ao plano |

**Acompanhamento** (âncora D0, recorrente)

| Prazo | Tipo | Item |
| --- | --- | --- |
| Toda sexta | Entrega | Enviar o relatório da semana (etapa 07) |
| A cada 15 dias | Fazer | Check-in no grupo: dúvida, pedido, elogio |
| D+60 | Reunião | Revisão de 60 dias |
| D+90 | Reunião | Revisão de 90 dias + pesquisa de satisfação (0 a 10) |
| Mensal | Reunião | Reunião de resultados com o político ou o chefe de gabinete |

**Renovação** (âncora R; etapa 10)

| Prazo | Tipo | Item |
| --- | --- | --- |
| R-60 | Fazer | Montar o dossiê de valor |
| R-45 | Reunião | Reunião de renovação |
| R-30 | Fazer | Enviar a proposta de renovação (dono: vendedor) |
| R-15 | Pedir ao cliente | Assinar a renovação |

### Automações (rodam no worker existente, `/api/internal/worker/tick`)

| # | Gatilho | O que acontece |
| --- | --- | --- |
| A1 | Venda ganha (`sale-completion-service.ts`) | Cria `ClientRelationship` em `WELCOME` na mesma transação, com dono = `onboardingOwnerMemberId` (campo já existente) ou fila do CS, e itens de Boas-vindas. Chave idempotente por oportunidade. |
| A2 | D0 marcado ou alterado | Cria ou recalcula as datas dos itens ancorados em D0 que ainda estão abertos. Itens concluídos não mudam. Registra no histórico. |
| A3 | Todos os itens obrigatórios da fase concluídos ou pulados | Avança para a próxima fase e cria os itens dela. Integração concluída grava `integratedAt`. |
| A4 | Item vence | Aparece como Atrasado. Às 8h do dia seguinte notifica o dono (`Notification` do CRM e, a partir da etapa 08, Slack). Com mais de 3 dias, avisa também o gestor. |
| A5 | Recorrência | Cria a ocorrência seguinte quando a atual é concluída ou na data, o que vier primeiro. Chave `recurrenceKey` impede duplicar. |
| A6 | Pendência do cliente parada há 5 dias | Cria o item "Cobrar {pedido}" com mensagem pronta. Se for o 2º lembrete, envolve o vendedor. |
| A7 | R-60 (etapa 10) | Move o cliente para `RENEWAL` e cria os itens da fase. |

Mudar de fase à mão é sempre possível (com motivo) e prevalece sobre a automação.

## Contratos e permissões

Automações rodam como ator de sistema do workspace e gravam `RelationshipEvent` com chave idempotente. Worker reexecutado não duplica nada. Falha de automação não desfaz a venda: o fechamento grava a linha na mesma transação, e o resto é tarefa do worker com nova tentativa.

## Cenários e aceite

- [ ] Venda ganha em teste de integração cria linha + itens. O replay do fechamento não duplica.
- [ ] Marcar e remarcar D0 recalcula só itens abertos.
- [ ] Concluir o último obrigatório avança a fase. Fase manual não é desfeita pela automação.
- [ ] Recorrência semanal de sexta em fuso de São Paulo, inclusive em véspera de feriado.
- [ ] Atraso notifica uma única vez por item e por dia.

## Migração, reversão e verificação em produção

Migration só se faltar campo no template. Publicar o template inicial por seed revisado. Reversão: desligar as automações por configuração do workspace (`relationship.automations.enabled`) sem voltar o app.
