# 04 · Formulário de onboarding e agendamento da integração

## Dependências

Aceite da etapa 03.

## Escopo e integração

### Formulário

Reusar o construtor de formulários de `src/modules/marketing-forms` e as páginas públicas `src/app/f/[slug]`. Hoje toda resposta vira lead (`marketing-form-submission-service.ts`). Criar um novo destino `CLIENT_RELATIONSHIP`:

- O formulário de onboarding é um formulário normal do construtor, marcado como "Onboarding de cliente".
- Para cada cliente, o CRM gera um **link com token** (`/f/[slug]?r=<token>`), de uso do cliente, com validade e sem dados pessoais na URL.
- A resposta **não cria lead**. Ela grava `RelationshipUpdate` do tipo `FORM_RESPONSE` na ficha, conclui o item "Responder o formulário" e cancela os lembretes.
- Na ficha, a resposta aparece organizada por seção. A aba Plano 30/60/90 sugere metas a partir das respostas.
- Resposta parcial (já suportada no módulo) aparece como "Começou a responder".

Perguntas sugeridas (o Matheus ajusta no construtor): quem decide · quem vai usar no dia a dia (nomes e funções) · rotina atual do gabinete · principais demandas e bairros · redes sociais · metas para 30, 60 e 90 dias · melhores dias e horários para a integração.

### Agendamento da integração

Reusar a agenda pública (`public-agenda-service.ts`, `src/app/f/agenda`) com a agenda do dono da conta e duração de 60 minutos. Ao agendar:

- grava `integrationAt` (D0) e dispara a automação A2;
- conclui o item "Agendar a data da integração";
- cria a reunião na Agenda do CRM, vinculada à conta.

Sem a agenda pública, o dono informa a data na ficha e o efeito é o mesmo.

## Contratos e permissões

Token por relacionamento, aleatório e com expiração de 30 dias, regenerável pelo dono. Página pública sem nenhum dado do cliente além do nome do mandato. Rate limit igual ao dos formulários públicos.

## Cenários e aceite

- [ ] Resposta com token válido conclui o item e aparece na ficha. Token inválido ou expirado mostra aviso e não grava.
- [ ] Formulário de lead continua criando lead (não regressão).
- [ ] Agendar pela agenda pública grava D0 e recalcula prazos.

## Migração, reversão e verificação em produção

Migration aditiva: destino novo do formulário e tabela de tokens. Reversão: desligar o destino. O formulário continua existindo.
