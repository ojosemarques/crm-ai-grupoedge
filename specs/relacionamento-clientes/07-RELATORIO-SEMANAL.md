# 07 · Relatório de sexta (valor semana a semana)

## Dependências

Aceite da etapa 06 (dados de uso). Funciona sem a 06, com preenchimento manual, se for preciso antecipar.

## Escopo e integração

Objetivo: o cliente vê, toda sexta, o que foi feito por ele (pelos agentes de IA, pela equipe dele no app e pelo nosso time). Assim ele percebe valor contínuo e renova.

### Fluxo

1. **Sexta, 8h (worker):** para cada cliente em Adoção ou Acompanhamento, gera o rascunho `WeeklyReport` (segunda a quinta + sexta até 8h) e deixa o item "Enviar o relatório da semana" com o rascunho anexado.
2. **Dono revisa na ficha:** edita o texto, escolhe o destaque da semana e acrescenta o que o nosso time fez.
3. **"Marcar como enviado":** grava o relatório final (imutável), conclui o item e registra no histórico. O envio é feito pelo dono no grupo de WhatsApp: botão "Copiar texto" e, opcionalmente, link público só leitura.
4. **Até 17h sem envio:** o item fica atrasado (A4), e a coluna "Último relatório" do quadro mostra a falha.

### Conteúdo (blocos fixos)

| Bloco | Conteúdo | Fonte |
| --- | --- | --- |
| Números da semana | Atendimentos feitos pela IA, demandas registradas e resolvidas, mensagens trocadas, conteúdos e posicionamentos gerados, agenda organizada | Foto de uso (etapa 06) |
| O que o nosso time fez | Itens *Fazer*, *Entrega* e *Demanda* concluídos na semana | Relacionamento |
| Destaque da semana | Uma vitória concreta (ex.: "47 demandas do bairro X respondidas") | Dono escolhe; o sistema sugere o maior número |
| Quem usou | Pessoas ativas da equipe (contagem; nomes só se o dono quiser) | Foto de uso |
| Acumulado desde o início | Totais desde D0, com a conta explicada (ex.: tempo economizado = atendimentos × minutos médios configurados) | Fotos somadas |
| Próximos passos | Próximos itens do plano e pedidos ao cliente em aberto | Relacionamento |

Regra: nenhum número inventado. Sem dado, o bloco diz "sem dado nesta semana" e não é preenchido com estimativa.

### Link público (opcional, D5)

`/r/[token]`: página só leitura do relatório, com a marca da Politizai, sem dados de outros clientes e com expiração configurável. Registra visualizações (abriu / não abriu) para a saúde. Relatório não aberto por 2 semanas vira sinal de Atenção.

### Painel do relatório

Em `/relacionamento`: filtro "Relatórios desta sexta" com Pendente / Enviado / Aberto por cliente, e taxa semanal de envio no painel (etapa 09).

## Contratos e permissões

O relatório final é imutável. Correção gera nova versão com motivo. O texto ao cliente sai só pelas mãos do dono (mensagem a cliente sempre passa por revisão humana).

## Cenários e aceite

- [ ] Rascunho gerado uma vez por cliente e por semana (idempotente), no fuso de São Paulo.
- [ ] Cliente sem vínculo com o app gera rascunho só com os blocos do CRM e avisa no topo.
- [ ] Link público não expõe nada além do relatório. Token inválido dá 404.
- [ ] Teste de snapshot do texto de WhatsApp (sem markdown quebrado, até cerca de 1.500 caracteres).

## Migração, reversão e verificação em produção

Migration aditiva (`WeeklyReport`, tokens, visualizações). Reversão: desligar a geração. Os itens de sexta continuam como tarefa manual.
