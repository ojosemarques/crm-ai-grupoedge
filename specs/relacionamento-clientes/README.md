# Relacionamento Clientes

Roadmap e spec do canal único de pós-venda do CRM: onboarding, tarefas, pedidos ao cliente, demandas, saúde, relatório semanal e renovação, num quadro no estilo Monday/ClickUp.

## O problema

Nas palavras do Matheus (onboarding/CS): a gestão dos clientes está bagunçada. Ele não sabe com clareza:

- em que fase cada cliente está e qual é o próximo passo;
- o que fazer para cada cliente, o que pedir, quando pedir e o que o cliente deve preencher;
- quais demandas apareceram de cada cliente e em que pé estão.

Ele quer organização, não esquecer nada e manter o cliente usando e interagindo com a plataforma.

## Como funciona hoje (processo real)

1. Venda fechada.
2. O cliente entra no grupo de WhatsApp dele.
3. O Matheus envia um formulário com perguntas para o cliente responder.
4. Com o formulário respondido, o cliente marca a data da integração.
5. **Integração (D0):** em call, o Matheus cria a conta com o cliente, explica o sistema, o uso, o que a equipe deve fazer e o que esperar em 30, 60 e 90 dias.
6. Depois, acompanhamento. Hoje esse acompanhamento não tem rotina fixa.

**D0 é a data da integração**, quando o cliente de fato passa a ser cliente ativo. O que acontece antes (boas-vindas, formulário, agendamento) conta a partir da data da venda, chamada aqui de **V0**.

## Ferramentas do dia a dia e o papel de cada uma

| Ferramenta | Papel neste projeto |
| --- | --- |
| **CRM** | Fonte única da verdade. Tudo é gravado aqui. |
| **MCP do CRM** | Passa a expor o Relacionamento para leitura e atualização pelas IAs do time (etapa 08). |
| **MCP do app Politizai** | Leitura do uso de cada cliente no app (último acesso, pessoas ativas, uso por módulo). Alimenta a saúde e o relatório. |
| **MCP de Ads** | Fora do escopo do pós-venda. Só entra se o cliente contratar mídia. |
| **Slack** | Avisos internos: agenda do dia, atrasos, saúde em risco, relatórios a enviar. |
| **WhatsApp (grupo do cliente)** | Canal com o cliente. O CRM gera as mensagens prontas e registra o que foi enviado e combinado. Não há envio automático (não existe integração oficial com grupos de WhatsApp). |

## Como fica

**Menu Clientes:** `Clientes e empresas` · `Relacionamento Clientes`.

Saem do menu: Onboarding, Sucesso do cliente, Atendimento e satisfação, Renovações e expansão. Em produção essas quatro telas têm **zero registros** (consulta de 14/12/2026). Nada é perdido.

**Relacionamento Clientes** é um quadro em que:

- **cada cliente é uma linha**, agrupada pela **fase**: Boas-vindas → Integração → Adoção → Acompanhamento → Renovação (+ Pausados/Encerrados);
- **as atividades são subitens** da linha, cada uma com tipo, dono, prazo e status. Os tipos: *Fazer* (nós fazemos), *Pedir ao cliente* (cobrar dele), *Reunião*, *Entrega* e *Demanda*;
- **colunas:** Cliente · Dono · Fase/Etapa · Progresso · Próximo passo · Prazo · Pendências do cliente · Saúde · Uso do app · MRR · Renovação · Último relatório;
- **o histórico fica dentro do cliente:** comentários, resumos do WhatsApp, reuniões gravadas no Fathom, formulário respondido e mudanças de fase;
- **templates com automação** criam as atividades com datas a partir de V0/D0 e movem o cliente de fase sozinho;
- **visões:** Tabela · Kanban · Calendário · Minha semana · Painel.

## Princípios para não quebrar nada

1. **Só migrations aditivas** até a etapa 11. As tabelas antigas ficam intactas até a limpeza final.
2. **Liga-desliga:** o canal novo aparece por permissão própria (`relationship.read`/`relationship.manage`). O menu antigo só sai quando o quadro novo estiver em uso (etapa 02).
3. **Rotas antigas redirecionam** para `/relacionamento` em vez de dar 404 (links salvos, Copilot, notificações).
4. **Fechamento de venda continua igual.** `sale-completion-service.ts` hoje cria opcionalmente o handoff do onboarding antigo. Ele passa a criar a linha de Relacionamento, na mesma transação e com chave idempotente. O handoff antigo só é desligado depois.
5. **Tudo que escreve passa por um serviço** com workspace, permissão, auditoria e idempotência, como no resto do CRM. A interface nunca grava direto no banco.
6. **Cada etapa termina publicada e conferida em produção** (Workers Builds a partir da `main`), com dry-run com ROLLBACK das migrations antes de aplicar.

## Roadmap

| Etapa | Entrega | Para o Matheus significa |
| --- | --- | --- |
| [00](00-BASE-E-DECISOES.md) | Inventário, decisões, permissões e baseline de testes | — |
| [01](01-DADOS.md) | Tabelas novas, serviço e carga dos clientes atuais | — |
| [02](02-QUADRO-E-FICHA.md) | Quadro em tabela, ficha do cliente, Minha semana, troca do menu | **Marco 1:** passa a trabalhar no CRM |
| [03](03-TEMPLATES-E-AUTOMACOES.md) | Templates por fase, venda → linha, D0, avanço de fase, atrasos, recorrências | **Marco 2:** o CRM diz o que fazer e quando |
| [04](04-FORMULARIO-E-INTEGRACAO.md) | Formulário de onboarding por cliente e agendamento da integração | O cliente responde e agenda sozinho |
| [05](05-DEMANDAS.md) | Demandas que surgem do cliente | Nada se perde no WhatsApp |
| [06](06-USO-DO-APP-E-SAUDE.md) | Uso do app no CRM, saúde e alertas | Sabe quem parou de usar antes do cliente sumir |
| [07](07-RELATORIO-SEMANAL.md) | Relatório de sexta com rascunho automático | **Marco 3:** o cliente vê valor toda semana |
| [08](08-SLACK-E-MCP-DO-CRM.md) | Avisos no Slack e ferramentas no MCP do CRM | Recebe o dia no Slack e consulta por IA |
| [09](09-VISOES-E-PAINEL.md) | Kanban, calendário e painel de gestão | Gestor enxerga a carteira inteira |
| [10](10-RENOVACAO.md) | Renovação com dossiê de valor | Renovação vira rotina, não surpresa |
| [11](11-LIMPEZA-DO-LEGADO.md) | Remover módulos e tabelas antigas | — |

As etapas 00 a 03 formam o mínimo para o Matheus usar no dia a dia. As etapas 04 a 07 podem andar em paralelo depois da 03. As etapas 08 a 10 dependem de 06 e 07. A etapa 11 vem por último.

## Decisões pendentes

| # | Pergunta | Proposta |
| --- | --- | --- |
| D1 | Quem são os donos de conta além do Matheus? | Dono = membro do workspace. Gestor vê todos. |
| D2 | Os 14 clientes já vendidos entram em que fase? | Carga sugere a fase pela data da venda e pelo uso no app. O Matheus confirma cliente a cliente na etapa 01. |
| D3 | Como o CRM lê o uso do app Politizai? | Leitor no servidor com credencial própria, guardada como secret no Cloudflare, gravando uma foto diária. A fonte (API do app ou banco de leitura) é decidida na etapa 06. |
| D4 | Qual canal do Slack recebe os avisos? | `#cs` com bot próprio do CRM (secret `SLACK_BOT_TOKEN`) e mensagem individual ao dono. |
| D5 | O relatório de sexta vai ao cliente como texto de WhatsApp, PDF ou link? | V1: texto pronto para colar + link público só leitura. PDF depois. |
| D6 | Qual é a data de renovação? | Fim do contrato (`ContractVersion.proposedEndsAt`) ou, sem ela, V0 + 12 meses, editável. |
| D7 | O que o MCP do CRM pode ler e escrever no Relacionamento? | Leitura: escopo `crm:read`. Escrita: novo escopo `relationship:write` só para criar atividade, concluir, comentar e registrar demanda. Nada financeiro sem papel de sócio. |

## Status da implementação (14/12/2026)

Todas as etapas 00 a 11 foram implementadas e publicadas. A remoção física das tabelas antigas (passo 5 da etapa 11) está na migração `20261214230000_relacionamento_limpeza_legado`, aplicada em produção com confirmação humana (veja abaixo).

| Etapa | Status | Onde está |
| --- | --- | --- |
| 00–01 | Feito | Migração `20261214200000_relacionamento_clientes`, `src/modules/relationship`, permissões `relationship.*` |
| 02 | Feito | `/relacionamento` (Quadro, Minha semana, ficha `?cliente=`), menu Clientes = Clientes e empresas + Relacionamento Clientes |
| 03 | Feito | Template editável em Configurações; worker `relationship` no tick de cada minuto |
| 04 | Feito | Formulário nativo `/cliente/formulario/[token]`, editável em Configurações |
| 05 | Feito | Demandas e pedidos ao cliente na ficha (aba Pedidos e demandas) |
| 06 | Feito no CRM | Leitor `crm_reader` no banco do app + secret `POLITIZAI_APP_USAGE_DATABASE_URL`; vínculo da conta na aba Uso do app |
| 07 | Feito | Rascunho toda sexta às 8h, edição, cópia, link público `/cliente/relatorio/[token]` com contagem de aberturas |
| 08 | Feito | MCP do CRM v1.9.0. Leitura (`crm:read`): `listar_relacionamento`, `detalhar_relacionamento_cliente`, `consultar_agenda_relacionamento`, `consultar_relatorio_semanal`, `consultar_saude_carteira`. Escrita (escopo novo `relationship:write`, RBAC do membro delegado, auditada como `crm.mcp.write`, idempotente por chave): `criar_atividade_relacionamento`, `concluir_atividade_relacionamento`, `registrar_demanda_cliente`, `comentar_relacionamento`. Slack: código pronto, liga com o secret `SLACK_BOT_TOKEN` |
| 09 | Feito | Kanban (arrastar pede motivo), Calendário, Painel |
| 10 | Feito | Entrada automática em Renovação a 60 dias do fim, dossiê de valor, "Renovado até" ao voltar para Acompanhamento |
| 11 | Feito | Fechamento de venda: o responsável escolhido vai para o Relacionamento (sem exigir modelo de onboarding). Telas antigas só redirecionam; APIs, módulos, backfills, seeds, permissões `onboarding.*`, `customer_success.*`, `customer_service.*`, `farmer.*` removidos. Ficha da empresa, Copilot, busca do Copilot, home, fila de atividades e métricas (renovação, churn, entrega) leem o Relacionamento. Migração `20261214230000_relacionamento_limpeza_legado` remove as 42 tabelas antigas (trava se houver linha) |

### Desvios em relação ao spec

- **Venda → cliente:** o worker cria o cliente no quadro a partir das oportunidades `WON` fechadas depois da ativação (`autoCreateSince`), com o responsável escolhido no fechamento (gravado na auditoria `sale.completed`) ou o padrão. O fechamento não escreve no Relacionamento dentro da transação da venda, para não arriscar o fluxo de vendas.
- **Formulário:** é nativo do Relacionamento, e não o construtor de formulários do Marketing, para não acoplar com Marketing.
- **Reuniões:** reuniões do Relacionamento são atividades do tipo Reunião. O CRM não cria `Meeting` (evita os e-mails automáticos da agenda comercial).
- **`customer_handoffs` fica:** é usado pela pausa humana do construtor de automações e pela automação de ganho/perda, não só pelo pós-venda antigo.
- **Métricas:** taxa de renovação = saídas de Renovação para Acompanhamento sobre saídas para Acompanhamento ou Encerrado; logo churn = clientes movidos para Encerrado; serviço entregue = integração (D0) feita.
- **Importação:** clientes antigos entram na fase escolhida. Atividades de fases anteriores e prazos já vencidos ficam como "puladas", não como atraso.
