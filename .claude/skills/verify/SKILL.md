---
name: verify
description: Verifica uma mudança do CRM antes de publicar, abrir PR ou dizer que terminou. Roda a checagem rápida, exercita o fluxo alterado e acompanha a verificação completa na VPS.
---

1. **Rápido:** `pnpm verificar:rapido`. Saída 0 passou, 1 falhou, 2 algum teste estourou o tempo.
2. **De verdade:** exercite o que mudou. Tela: `pnpm dev`, com computador e celular, estado vazio e erro. Regra de negócio: teste no módulo. Banco: `pnpm db:up` e `pnpm test:integration -- <arquivo>`. Bug: o teste novo falha sem a correção.
3. **Completo, em segundo plano:** o push dispara `CI enxuto (VPS)`. Veja com `gh run list --workflow ci-vps.yml --limit 1`. Siga trabalhando; se ficar vermelho por sua causa, corrija.

O smoke público de produção é `https://crm.edgegrupo.com/api/health`. Diga o que não deu para testar.
