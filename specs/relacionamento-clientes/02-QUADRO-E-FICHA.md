# 02 · Quadro, ficha do cliente e troca do menu

## Dependências

Aceite da etapa 01.

## Escopo e integração

Rota nova `src/app/relacionamento` e API `src/app/api/relationship`. Seguir o design system do CRM (`crm-design-system.css`) e os padrões de workspace das outras telas (`*-workspace.tsx`, `loading.tsx`, `error.tsx`).

### Quadro (visão Tabela)

- **Grupos recolhíveis por fase**, com contador e soma de MRR (só com `relationship.financial.read`).
- **Colunas:** Cliente · Dono (avatar) · Etapa · Progresso da fase (barra) · Próximo passo · Prazo (vermelho se vencido) · Pendências do cliente (número) · Saúde (selo) · Uso do app (a partir da etapa 06) · MRR · Renovação · Último relatório (a partir da etapa 07).
- **Filtros fixos no topo:** Meus clientes / Todos · Atrasados · Saúde em risco · Esperando cliente · Busca.
- **Ações na linha:** abrir · concluir o próximo passo · adiar · mudar dono.

### Ficha do cliente (abre dentro da linha ou em painel lateral)

- **Cabeçalho:** nome, fase, etapa, dono, vendedor, V0, D0, renovação, saúde (editável, com nota), link para a conta em `/contas/[accountId]`.
- **Aba Atividades:** subitens agrupados por fase. Fase atual aberta, anteriores recolhidas. Criar item rápido (título + tipo + dono + prazo). Concluir com resultado opcional. Itens *Pedir ao cliente* mostram o botão "Copiar mensagem" com o texto pronto.
- **Aba Histórico:** linha do tempo de `RelationshipUpdate`, caixa de comentário e "Colar resumo do WhatsApp".
- **Aba Plano 30/60/90:** o que foi combinado na integração, em três blocos editáveis. Aparece no relatório (etapa 07) e na renovação (etapa 10).

### Minha semana

Lista do dono, de segunda a domingo: Atrasados · Hoje · Esta semana · Esperando cliente. Cada item mostra o cliente e leva à ficha. É a tela inicial do Matheus.

### Troca do menu (`app-shell.tsx`)

- Seção Clientes passa a ter só `Clientes e empresas` (`/contas`) e `Relacionamento Clientes` (`/relacionamento`, permissão `relationship.read`).
- Atualizar o array `sections` (`paths` da seção `customers`).
- `/onboarding`, `/customer-success`, `/customer-service` e `/farmer` respondem com redirect 308 para `/relacionamento`. As APIs antigas continuam no ar até a etapa 11.
- Copilot (`copilot-context.ts`, `copilot-record-search.ts`) passa a ler o Relacionamento no lugar dos módulos antigos.

## Contratos e permissões

Toda ação chama o `RelationshipService`. Escopo OWN e workspace aplicados no servidor. Sem `relationship.financial.read`, a API não devolve MRR (não basta esconder na tela).

## Cenários e aceite

- [ ] Quadro com 50 clientes e 1.000 itens abre em menos de 1,5 s em produção.
- [ ] Concluir um item atualiza próximo passo, progresso e pendências na hora.
- [ ] Teste Chromium (desktop e celular): abrir ficha, criar item, concluir, comentar, mudar saúde.
- [ ] Rotas antigas redirecionam. Menu mostra só os dois itens. Perfis sem permissão não veem o item.
- [ ] Teste de não regressão do fechamento de venda e de `/contas`.

## Migração, reversão e verificação em produção

Sem migration. Reverter = voltar o commit (o menu antigo volta). Conferir em produção com sessão de administrador e de um dono de conta.
