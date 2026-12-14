# 05 · Demandas do cliente

## Dependências

Aceite da etapa 02. Pode andar em paralelo com 04.

## Escopo e integração

Demanda é o que o cliente pede fora do roteiro: dúvida, ajuste, problema no app, pedido novo. Hoje se perde no grupo de WhatsApp.

- É um `RelationshipItem` com `kind = DEMAND` e campos extras: `category` (Dúvida, Ajuste/configuração, Problema no app, Pedido novo, Outro), `priority` (Baixa, Normal, Alta, Urgente), `requestedAt`, `requestedBy` (texto: quem do gabinete pediu) e `channel` (WhatsApp, Reunião, Ligação, E-mail).
- **Prazo padrão por prioridade:** Urgente 4 h úteis · Alta 1 dia útil · Normal 3 dias úteis · Baixa 7 dias úteis. Editável.
- **Registro rápido na ficha e no quadro:** botão "+ Demanda", com o campo de texto preenchido a partir do que se colou do WhatsApp.
- **Problema no app:** botão "Abrir chamado de produto", que monta o texto do chamado (cliente, o que aconteceu, quando, quem, print) para colar no canal do produto. Por ora sem integração automática.
- **Quadro:** coluna "Demandas abertas" (número; vermelho se houver vencida).
- **Ficha:** seção "Demandas" acima das atividades.
- **Ao concluir:** campo "Resposta dada ao cliente", que vira texto pronto para o grupo.

Demandas não contam para o avanço de fase.

## Contratos e permissões

Mesmas regras de `relationship.manage`. A demanda nunca muda a saúde sozinha. Entra como sinal na etapa 06.

## Cenários e aceite

- [ ] Criar, priorizar, concluir e reabrir demanda. O prazo segue a prioridade em dias úteis do calendário versionado do CRM.
- [ ] Filtro "Com demanda vencida" no quadro e seção própria em Minha semana.

## Migração, reversão e verificação em produção

Migration aditiva (campos opcionais em `RelationshipItem`). Reversão: esconder o botão. Os dados ficam.
