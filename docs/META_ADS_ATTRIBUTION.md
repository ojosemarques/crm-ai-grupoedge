# Ligação anúncio → lead → reunião → venda (Meta Ads)

## Como a origem do lead é definida

Cada lead recebe uma origem de primeiro toque (`lead_ad_attributions`), gravada uma única vez e nunca sobrescrita:

| Evidência | Quando | Dados |
|---|---|---|
| `META_LEADGEN` | Lead do formulário nativo da Meta | `ad_id`, `adset_id`, `campaign_id`, `form_id`, página, plataforma (fb/ig) lidos do próprio lead na Graph API |
| `UTM` | Lead de site, landing page, quiz ou WhatsApp com UTM | `utm_*` da primeira visita; IDs Meta numéricos casam com a mídia sincronizada |
| `META_FORM` | Lead nativo cujo anúncio a Meta não devolve | Inferido pelo formulário instantâneo: o criativo do lead ad aponta o `lead_gen_form_id`. Um anúncio usando o formulário = anúncio exato; vários = desempate pelos leads reportados pela Meta no dia; persistindo o empate, fica só o conjunto ou a campanha em comum. Formulário usado em campanhas diferentes não é atribuído. |

Reunião, oportunidade e venda herdam a origem pelo lead, inclusive vendas cadastradas manualmente depois.
O casamento é sempre por ID Meta, nunca por nome.

Status: `RESOLVED` (anúncio ou campanha identificados), `ORGANIC` (a Meta informou lead orgânico), `PENDING` (aguardando consulta à Graph API), `NOT_AVAILABLE` (a Meta não devolveu o anúncio ou a UTM não traz ID Meta; `lastErrorCode` diz o motivo).

## Padrão de URL para os anúncios (time de marketing)

Use os parâmetros dinâmicos da Meta no campo "Parâmetros de URL" de todos os anúncios que levam ao site:

```
utm_source={{site_source_name}}&utm_medium=paid&utm_campaign={{campaign.id}}&utm_term={{adset.id}}&utm_content={{ad.id}}
```

- `utm_content={{ad.id}}` é o que liga o lead ao anúncio exato. Sem ele, o lead fica sem anúncio.
- `utm_campaign` e `utm_term` com IDs permitem atribuir ao menos campanha e conjunto se o anúncio for excluído.
- Não use nomes nos parâmetros: nomes mudam e não são casados.
- O `fbclid` é guardado (como hash) apenas quando a integração de landing page o envia; os formulários do CRM guardam só as UTMs, por isso o `utm_content={{ad.id}}` é obrigatório.
- Formulários nativos da Meta não precisam de UTM: o anúncio vem do próprio lead.

## Backfill e processamento

A tarefa `lead-ad-attribution` do worker (Cloudflare cron, a cada minuto):

1. A cada 5 minutos descobre leads sem origem (formulário nativo desde o início dos dados e leads com UTM) em lotes de 500.
2. Consulta cada lead nativo pendente na Graph API (`/{leadgen_id}?fields=ad_id,adset_id,campaign_id,form_id,platform,is_organic`), primeiro com o token de leads da Página e depois com o token de mídia (e tokens de outras BMs), 20 por chamada.
3. Falhas transitórias são repetidas a cada 30 minutos, até 5 tentativas; respostas sem anúncio e erros de permissão (HTTP 400) encerram na hora.
4. Busca uma vez o criativo dos anúncios antigos (25 por chamada) para conhecer o formulário de cada lead ad.
5. Infere o anúncio dos leads nativos sem `ad_id` pelo formulário (evidência `META_FORM`).

### Credenciais (diagnóstico de 02/12/2026)

Com as credenciais atuais a Graph API não devolve o anúncio do lead nativo: o token da Página lê o lead sem `ad_id` (`NATIVE_NO_AD_ID`), o token de mídia não tem acesso ao lead (`ADS_400_100_33`) e o token da outra BM não tem a capacidade (`ADS_act_…_400_3`). Para receber o anúncio exato direto da Meta, um administrador precisa dar ao usuário do token da Página acesso às contas de anúncio, ou ao token de mídia a permissão `leads_retrieval` com acesso à Página. Até lá vale a inferência pelo formulário.

O backfill roda sozinho após o deploy; não há passo manual.

## Ferramentas MCP (somente leitura)

`consultar_funil_midia` — funil por campanha, conjunto ou anúncio:

```json
{ "periodStart": "2026-11-01", "periodEnd": "2026-11-30", "level": "ad", "adId": "120251846895500124" }
{ "periodStart": "2026-11-01", "periodEnd": "2026-11-30", "level": "campaign", "accountId": "act_857477559328413", "resumo": true, "limit": 10 }
```

`listar_anuncios_meta` — criativo (formato, título, texto, CTA, link, miniatura) e conjunto (público, posicionamento, orçamento):

```json
{ "level": "ad", "campaignId": "120251846895610124" }
{ "level": "adset", "accountId": "act_1555507145900716", "limit": 50 }
```

`consultar_aquisicao` — agora com `modo` (`resumo` padrão, `completo` paginado), `limit` e `cursor`.

`consultar_atribuicao_marketing` — `summary.externalMedia`, `summary.adOrigin` (cobertura de origem de anúncio) e `summary.openReviewsByReason`.

`catalogar_indicadores` — `acquisition` com as definições de investimento, leads reportados pela Meta e leads do CRM.
