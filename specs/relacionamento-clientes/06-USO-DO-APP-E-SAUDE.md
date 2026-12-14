# 06 · Uso do app Politizai e saúde do cliente

## Dependências

Aceite da etapa 03 e decisão D3.

## Escopo e integração

### Leitura do uso

O app Politizai já expõe, para leitura, por conta:

- plano, status e último acesso;
- pessoas da conta com último acesso;
- uso dos últimos 30 dias por módulo (assistente de IA, equipe de IA, agenda, demandas, painel, posicionamento, comunicação, apoiadores, WhatsApp, atendimento de IA, território…);
- erros.

- **Adaptador no servidor** (`relationship/application/app-usage-source.ts`), com interface única e implementação decidida em D3: API/MCP do app com token de serviço, ou leitura no banco do app com role só de leitura. Credencial como secret do Worker no Cloudflare. Nunca no código nem no chat.
- **Foto diária** (`ClientAppUsageSnapshot`): por relacionamento e dia, grava último acesso, pessoas ativas em 7 e 30 dias, dias com uso na semana, uso por módulo (JSON) e números de valor para o relatório (atendimentos feitos pela IA, demandas registradas e resolvidas, mensagens enviadas e recebidas, conteúdos gerados). Roda no worker uma vez por dia, de madrugada. Falha de leitura não apaga a foto anterior: marca "dado desatualizado".
- **Vínculo conta CRM ↔ conta do app** (`appAccountRef`): sugerido por nome na carga e confirmado pelo dono. Cliente sem vínculo mostra "Ligar ao app".

### Colunas e ficha

- **Quadro:** coluna "Uso do app" com selo Ativo / Fraco / Parado / Nunca acessou e último acesso.
- **Ficha:** aba "Uso" com pessoas (quem usa e quem não usa), gráfico de 8 semanas e módulos usados e não usados. Sugestão: "ninguém usou Demandas, vale um treino".

### Saúde

- **Saúde sugerida, calculada:**
  - **Risco** com qualquer destes: sem acesso há 14 dias; pendência do cliente parada há 10 dias; nota de satisfação até 6; pagamento em atraso (lido de Cobranças, sem valor na tela para quem não tem permissão financeira).
  - **Atenção** com qualquer destes: sem acesso há 7 dias; menos de 2 pessoas ativas; relatório não enviado na semana; demanda urgente vencida.
  - **Saudável** no restante.
- **Saúde confirmada:** o dono confirma ou ajusta toda segunda, com nota curta. É a coluna Saúde do quadro. Sugestão e confirmação divergentes aparecem com um ícone.
- A regra fica numa versão configurável (`RelationshipHealthRule`), no padrão de `CustomerHealthRuleVersion`.

### Alertas

| Gatilho | Item criado para o dono |
| --- | --- |
| Cliente passou para Risco | "Ligar para {cliente}: {motivo}" |
| Pessoa-chave do gabinete parou de usar por 7 dias | "Reativar {pessoa}", com mensagem pronta |
| Integração feita há 3 dias e ninguém acessou | "Primeiro acesso não aconteceu" |

## Contratos e permissões

Só o necessário do app é copiado para o CRM: nomes de pessoas do gabinete e último acesso, sem telefone e sem e-mail. Leitura limitada a `relationship.read` com o escopo do dono.

## Cenários e aceite

- [ ] Foto diária idempotente por dia. App fora do ar mantém a última foto e marca como desatualizada.
- [ ] Regras de saúde cobertas por testes unitários com casos limite (exatamente 7 e 14 dias).
- [ ] Alertas não se repetem enquanto o motivo continuar o mesmo.

## Migração, reversão e verificação em produção

Migration aditiva (snapshot, regra de saúde, `appAccountRef`). Secret novo no Worker, conferido sem expor o valor. Reversão: desligar o job. As colunas mostram "sem dado".
