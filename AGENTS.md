<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# CRM do Grupo Edge

CRM comercial interno da Politizai: leads, vendas, propostas, cobrança e relacionamento com clientes. Produto: `docs/PRODUCT.md`. Design: `docs/CRM_DESIGN_SYSTEM.md`. Segurança e ameaças: `docs/SECURITY.md`. Vários documentos de `docs/` são relatórios datados (PROD*, STAGE*, ETAPA*); na dúvida, vale o código.

## O que nunca muda

- Autorização no servidor. `workspaceId`, papel e ator vêm da sessão, nunca do que o cliente manda.
- Dado de negócio real ou estado vazio. Dinheiro em centavos de BRL; datas em UTC, exibidas em `America/Sao_Paulo`.
- Mudança relevante gera auditoria na mesma transação. Histórico só acrescenta.
- Dados de cidadão e de gabinete não entram aqui (`docs/CRM_COMMERCIAL_DATA_BOUNDARY.md`).
- Interface em PT-BR. Segredo e dado pessoal não vão para log, erro ou commit.

## Código

Monólito modular em `src/modules/<área>`: tela e rota chamam o caso de uso, e o caso de uso aplica a regra. A interface não importa Prisma (`docs/ARCHITECTURE.md`). pnpm e Node 22.

## Verificar

- **Sempre, antes de publicar ou dizer que terminou:** `pnpm verificar:rapido` (tipos, lint, testes ligados à mudança e segredos; cerca de um minuto). Vale também para "direto na main".
- **Completo:** roda sozinho (`ci-vps.yml`, no runner do GitHub, gratuito porque o repositório é público) em todo push na `main` e em todo PR, com migrations do zero, integrações, build e teste do app. Não espere parado; confira no fim com `gh run list --workflow ci-vps.yml --limit 1` e corrija se ficar vermelho.
- Repositório público: nunca ligue a VPS como runner aqui, porque um PR de fora rodaria código nela, e nunca publique dado de cliente ou detalhe de infraestrutura.
- Tela que alguém usa: abra e olhe, em computador e celular.
- `ci.yml` é o gate manual de release, com relatório e SBOM.

## Produção e deploy

- Cloudflare é o provedor exclusivo de build, deploy, runtime, cron, domínio e secrets deste projeto.
- A produção é o Worker `grupo-edge-crm`, na conta `Grupo Edge / Voukye`, publicado automaticamente pelo Workers Builds a partir da branch `main` do repositório `ojosemarques/crm-ai-grupoedge`.
- O domínio canônico é `https://crm.edgegrupo.com`; a URL técnica é `https://grupo-edge-crm.grupo-edge-voukye.workers.dev`.
- Não criar, reconectar, configurar nem executar deployments na Vercel. O projeto Vercel legado pode existir apenas como rollback inativo e sem integração Git.
- Antes de qualquer mudança em produção, confirmar conta, Worker, repositório, branch, commit, domínio, bindings e secrets no Cloudflare. Nunca expor valores de secrets.
- A configuração versionada do Cloudflare é `cloudflare.config.ts`; build e deploy oficiais usam `pnpm build:vinext` e `pnpm deploy:vinext`.
- O build da Cloudflare não aplica migration. Mudança em `prisma/` precisa de um passo próprio em produção, com o OK do usuário e compatível com o código que já está no ar.
- Banco, login e permissões, cobrança e mensagens a clientes pedem revisão de um agente que não escreveu a mudança e o OK do usuário antes da `main`.
