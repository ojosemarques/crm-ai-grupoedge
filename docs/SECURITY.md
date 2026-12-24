# Segurança

Guardamos contatos comerciais, conversas, propostas e dados financeiros.

| Quem ataca ou erra | O que tentaria | Defesa que precisa continuar de pé |
|---|---|---|
| Usuário sem permissão | Ver ou mudar registro de outra pessoa, equipe ou workspace | Permissão e escopo no servidor, `workspaceId` da sessão em toda consulta |
| Pessoa sem login | Abusar de formulário, webhook, agenda pública ou API | Validação com Zod, assinatura, limite de uso e resposta mínima |
| Agente de IA ou cliente MCP | Ler além do autorizado ou agir sozinho | OAuth com escopos, permissão atual de quem autorizou, confirmação em ação sensível |
| Texto malicioso em mensagem ou formulário | Fazer a IA revelar ou alterar dado | Texto de terceiro é dado, nunca ordem |
| Vazamento de credencial | Acessar banco, pagamento ou WhatsApp | Segredos só na Cloudflare; `pnpm security:scan` no repositório |
| Nós mesmos | Migration, exclusão ou cobrança errada | Revisão independente, migration testada do zero, auditoria que só acrescenta |

Ao mudar uma dessas áreas, prove a defesa com um teste negativo (outro workspace, papel sem permissão, sem login).

Detalhes: `PERMISSIONS.md`, `OBSERVABILITY_SECURITY_PRIVACY.md`, `PRIVACY_AND_RETENTION.md`, `CRM_MCP.md`, `SECURITY_RELEASE_GATE.md`.
