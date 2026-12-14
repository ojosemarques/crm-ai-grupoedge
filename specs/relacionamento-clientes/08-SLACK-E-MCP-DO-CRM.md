# 08 · Slack e MCP do CRM

## Dependências

Aceite das etapas 03 e 05. Os blocos de saúde e relatório dependem de 06 e 07.

## Escopo e integração

### MCP do CRM

O Relacionamento é exposto no **MCP do CRM** (`src/modules/crm-mcp`, endpoint `/api/mcp/crm`), para que as IAs do time autorizadas consultem e atualizem o relacionamento com o cliente. A mudança é só no CRM. Nenhuma ferramenta externa é alterada.

**Leitura** (escopo `crm:read`, respeitando o dono e o perfil do token):

| Ferramenta | Devolve |
| --- | --- |
| `listar_relacionamento` | Clientes por fase, dono, saúde, atrasados e esperando cliente |
| `detalhar_relacionamento_cliente` | Ficha: fase, etapa, próximo passo, itens abertos, demandas, plano 30/60/90 e últimas atualizações |
| `consultar_agenda_relacionamento` | Itens de hoje, da semana e atrasados de um dono |
| `consultar_relatorio_semanal` | Rascunho ou relatório final de um cliente e semana |
| `consultar_saude_carteira` | Distribuição de saúde e motivos |

**Escrita** (escopo novo `relationship:write`, cada chamada auditada como ação do MCP com o ator real):

| Ferramenta | Faz |
| --- | --- |
| `criar_atividade_relacionamento` | Cria um item (tipo, dono, prazo) |
| `concluir_atividade_relacionamento` | Conclui com resultado |
| `registrar_demanda_cliente` | Cria uma demanda |
| `comentar_relacionamento` | Adiciona ao histórico (ex.: resumo de conversa) |

Nada de mudar fase, saúde ou dono pelo MCP na V1. Nada financeiro sem papel de sócio.

### Slack

Bot do CRM com `SLACK_BOT_TOKEN` (secret no Worker) e canal definido em D4.

| Quando | Para quem | Mensagem |
| --- | --- | --- |
| Segunda a sexta, 8h | DM ao dono | "Seu dia": atrasados, hoje e pendências do cliente, com links |
| Sexta, 8h | DM ao dono | Relatórios a enviar hoje |
| Sexta, 17h | `#cs` | Relatórios enviados x pendentes (contagem) |
| Na hora | DM ao dono | Cliente virou Risco · demanda urgente criada · formulário respondido · integração agendada |
| Segunda, 9h | `#cs` / gestor | Resumo da carteira: fases, saúde, atrasos por dono |

Mensagens sem dado financeiro nem contato do cliente (dados do cliente só para quem é da área). Cada membro do CRM é ligado ao usuário do Slack por e-mail, na configuração.

### WhatsApp

Continua manual (não há integração oficial com grupos). O CRM entrega o texto pronto ("Copiar mensagem") e registra o envio.

## Contratos e permissões

Ferramentas novas em `crm-mcp-tool-scopes.ts`, testes de escopo em `crm-mcp.test.ts` e leitura limitada (`crm-mcp-bounded-reads`). Slack com retentativa, idempotência por evento e supressão por membro.

## Cenários e aceite

- [ ] Token só com `crm:read` não consegue escrever. Dono A, via MCP, não vê cliente do dono B.
- [ ] `detalhar_relacionamento_cliente` devolve a mesma fase, o mesmo próximo passo e os mesmos itens abertos da ficha.
- [ ] Resumo diário chega uma vez por dia e por pessoa, inclusive com o worker reexecutado.

## Migração, reversão e verificação em produção

Migration aditiva (vínculo membro ↔ Slack e registro de envios). Secret conferido sem expor valor. Reversão: desligar os avisos e o escopo de escrita.
