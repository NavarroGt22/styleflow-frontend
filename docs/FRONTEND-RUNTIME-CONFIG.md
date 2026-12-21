# Configuração runtime do frontend

Este frontend Next.js usa variáveis de ambiente em dois lugares: no browser, para
chamar a API SaaS, e no servidor/middleware, para resolver domínios white-label
antes de renderizar ou redirecionar uma página.

## Variáveis públicas

| Variável | Uso | Regras |
| --- | --- | --- |
| `NEXT_PUBLIC_API_URL` | Origem da API SaaS usada por `apiUrl`, SSR e middleware. | Informe apenas a origem, sem `/api/v1`. O código remove uma barra final e aceita valores sem esquema, assumindo `https://`. Ex.: `api.meucorteja.com` vira `https://api.meucorteja.com`. |
| `NEXT_PUBLIC_USE_MOCK_ADMIN` | Mantém o painel admin em modo mock quando `true`. | Se `NEXT_PUBLIC_API_URL` estiver ausente, `USE_MOCK_ADMIN` também fica ativo. |
| `NEXT_PUBLIC_BASE_DOMAIN` | Domínio-base da plataforma para classificar hosts e montar links `app.`/`admin.`. | Placeholders como `styleflow.com`, `meusite.com` e previews `*.vercel.app` não são tratados como domínio real de produção. |
| `NEXT_PUBLIC_PLATFORM_HOSTS` | Hosts extras que devem ser tratados como plataforma. | Lista separada por vírgulas, em minúsculas após normalização. |
| `NEXT_PUBLIC_PLATFORM_URL`, `NEXT_PUBLIC_PLATFORM_APP_URL`, `NEXT_PUBLIC_PLATFORM_ADMIN_URL` | Overrides explícitos para links gerados pelo painel. | Valores sem esquema recebem `https://`. Use quando os hosts canônicos não forem `app.<base>` e `admin.<base>`. |
| `NEXT_PUBLIC_APP_URL` | Fallback para `metadataBase` em páginas públicas do salão. | Usado só quando o request não traz `Host` confiável; `VERCEL_URL` é o fallback seguinte. |

`lib/config.ts` deriva `API_BASE_URL` de `NEXT_PUBLIC_API_URL` e monta
`API_PREFIX` adicionando `/api/v1`. Por isso, configurar
`NEXT_PUBLIC_API_URL=https://api.exemplo.com/api/v1` gera chamadas duplicadas
para `/api/v1/api/v1/...`.

## Variáveis privadas do servidor

As variáveis `PLATFORM_*` e `SUPPORT_*` são lidas apenas em handlers e helpers de
servidor. Elas continuam documentadas nos roteiros específicos:

- `docs/MASTER-CRM-IMPLEMENTATION.md`
- `docs/MASTER-CRM-RELEASE.md`
- `docs/SUPPORT-ACCESS-IMPLEMENTATION.md`

Não mova segredos para variáveis `NEXT_PUBLIC_*`: esse prefixo entrega o valor ao
bundle do navegador.

## Roteamento white-label

O middleware (`middleware.ts`) decide o fluxo pelo host do request:

1. Hosts de plataforma (`localhost`, previews, domínio do produto, `app.` e
   `admin.` do domínio-base) seguem o roteamento normal.
2. `admin.<domínio do salão>` resolve o slug em
   `GET <NEXT_PUBLIC_API_URL>/api/v1/tenants/resolve-host?host=<host>` e redireciona
   para `/admin/<slug>`.
3. `app.<domínio do salão>` resolve o mesmo endpoint e reescreve a raiz para
   `/app/<slug>`, mantendo a URL limpa.
4. `app.<domínio da plataforma>/<slug>` continua como atalho curto para
   `/app/<slug>`.

A resolução do host:

- envia `Accept: application/json` e `X-Custom-Host`;
- usa timeout de 2,5 segundos;
- cacheia apenas sucessos por 5 minutos no isolate do middleware;
- cai para o slug do path quando a API não está configurada ou está lenta.

Quando o middleware não consegue resolver um host `app.*`, `app/page.tsx` faz uma
tentativa SSR. Se ela também falhar, `components/client/HostSalonRedirect.tsx`
faz até três tentativas pelo browser antes de mostrar a mensagem de erro.

## Branding público do salão

As páginas em `/app/[salonSlug]` carregam
`/api/v1/tenants/public-branding/<slug>` no servidor por
`lib/client/salon-branding.ts`.

- O timeout do branding é de 3 segundos; timeout ou erro renderiza a página sem
  marca, em vez de travar o SSR.
- O resultado é memoizado por request com `react/cache`, compartilhando metadata,
  layout e página.
- `app/api/salon-brand/[salonSlug]/icon/route.ts` serve favicon do salão ou
  `public/favicon.svg` como fallback.
- `app/api/salon-brand/[salonSlug]/og/route.tsx` gera o card Open Graph
  1200x630 com logo, imagem hero e cor primária quando disponíveis.

## Diagnóstico rápido

- **Chamadas para `/api/v1/api/v1`:** remova `/api/v1` de
  `NEXT_PUBLIC_API_URL`.
- **White-label cai no login ou na tela "Abrindo a barbearia":** verifique se
  `NEXT_PUBLIC_API_URL` está definido no build/deploy e se
  `/tenants/resolve-host` reconhece o host público recebido no header `Host`.
- **Host da plataforma tratado como salão:** inclua o host em
  `NEXT_PUBLIC_PLATFORM_HOSTS` ou corrija `NEXT_PUBLIC_BASE_DOMAIN`.
- **Título/favicon do salão não aparecem:** confirme se
  `/tenants/public-branding/<slug>` retorna `brandName`, `faviconUrl` ou
  `logoUrl`; a página continua funcional sem esses campos.

## Verificação local

```bash
npm ci --no-audit --no-fund
node --test tests/platform-session.test.mjs tests/platform-money.test.mjs
npx tsc --noEmit --incremental false
npm run build
```

O build ignora erros de TypeScript por configuração do projeto; trate o
`npx tsc` separado como verificação bloqueante antes de publicar.

Para testar white-label manualmente em ambiente local, aponte um host de teste
para o servidor Next, configure `NEXT_PUBLIC_API_URL` para uma API que responda
`/api/v1/tenants/resolve-host`, e abra `http://app.<host-de-teste>/`.
