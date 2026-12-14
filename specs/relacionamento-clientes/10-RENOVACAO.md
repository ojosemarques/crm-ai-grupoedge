# 10 · Renovação com dossiê de valor

## Dependências

Aceite das etapas 03 e 07.

## Escopo e integração

- **`renewalAt`** vem do contrato (`ContractVersion.proposedEndsAt`) ou, sem ele, de V0 + 12 meses (D6). Editável na ficha com motivo.
- **Automação A7:** em R-60, move para `RENEWAL` e cria os itens da fase (template da etapa 03).
- **Dossiê de valor** (gerado em R-60, editável): acumulado dos relatórios desde D0, destaques de cada semana (o arquivo de vitórias), plano 30/60/90 comparado ao realizado, evolução do uso, satisfação e demandas atendidas. Sai como página só leitura, no mesmo formato do link do relatório, e texto curto para WhatsApp.
- **Resultado da renovação:** Renovado (volta para Acompanhamento com novo `renewalAt`), Renovado com expansão (vendedor cria a oportunidade no pipeline pelo botão da ficha), Pausado ou Encerrado (motivo obrigatório: preço, uso baixo, mudança política, fim de mandato, outro).
- Clientes Encerrados ficam no grupo próprio, sem itens automáticos, para análise de perda.

## Contratos e permissões

Expansão e renovação comercial continuam no pipeline e no fechamento de venda já existentes. O Relacionamento só cria a oportunidade e mostra o vínculo. Nenhum preço é sugerido pelo sistema.

## Cenários e aceite

- [ ] Cliente com contrato terminando em 60 dias entra na Renovação uma única vez.
- [ ] Dossiê sem dado de uso mostra só o que existe, sem estimativa.
- [ ] Encerrar exige motivo e para todas as recorrências.

## Migração, reversão e verificação em produção

Migration aditiva (motivo de encerramento, dossiê). Reversão: desligar A7.
