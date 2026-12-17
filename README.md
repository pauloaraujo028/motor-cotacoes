# Desafio Técnico Full Stack Pancore

## Vértice Proteção Veicular — Motor de Cotações

**Aplicação publicada:** [https://vertice-cotacoes.vercel.app/](https://vertice-cotacoes.vercel.app/)

**Manual de utilização:** [docs/MANUAL.md](docs/MANUAL.md)

Aplicação full stack para gestão comercial e cálculo de cotações de proteção veicular. Os dados oficiais em `dados.json` são usados na importação inicial e nos testes; em produção, novas cotações usam as configurações do Supabase. O motor TypeScript é independente da interface e segue as regras documentadas em `playbook.md`.

## Principais funcionalidades

- Dashboard comercial com indicadores e negociações recentes.
- Cadastro de clientes e veículos.
- Motor de cotações com regras comerciais e cálculo monetário em centavos.
- Comparação dos planos disponíveis, seus preços e serviços.
- Seleção de adicionais, aplicação de cupons e negociação de adesão.
- Histórico de cotações com snapshots imutáveis.
- Propostas públicas por link, com validade e revogação.
- Funil comercial com etapas e histórico de eventos.
- Configurações administrativas de regionais, bases, serviços, adicionais, planos e tabelas de preços.
- Gerenciamento de usuários e permissões por perfil.

## Stack e versões verificadas

- Next.js **16.5.2** com App Router.
- React e React DOM **19.3.1**.
- TypeScript.
- Supabase PostgreSQL, Auth e Row Level Security (RLS).
- Tailwind CSS **4.3.3** e componentes no estilo shadcn/ui.
- Supabase CLI **3.7.0**, executado via `npx`.
- Node.js **26.15.0** e npm **11.21.3** no ambiente de validação. O Next.js instalado requer Node.js `>=20.9.0`.
- Zod para validação de entradas e estruturas.

## Arquitetura

- `src/lib/quote-engine/`: dataset tipado, identificação de veículos, seleção de tabela e cálculos em centavos inteiros.
- `src/lib/supabase/quote-dataset.server.ts`: adaptador server-side paginado que reconstrói e valida o `QuoteDataset`.
- `src/app/actions/`: Server Actions para autenticação, fluxo comercial, propostas e configurações administrativas. A autorização é verificada no servidor e o banco aplica RLS.
- `supabase/migrations/`: onze migrations do schema, catálogos, CRM, snapshots, propostas, políticas e funções.
- `scripts/` e `tests/`: importação, testes unitários e verificações de integração.

Cada cotação guarda entrada, resultado, versão do motor e os dados usados em um snapshot JSONB imutável, além de projeções relacionais. Propostas públicas são derivadas desse snapshot. O banco armazena somente o hash do token; o acesso anônimo passa por uma função que valida token, validade e revogação.

## Requisitos e instalação local

É necessário Node.js `>=20.9.0`, npm, Git e acesso a um projeto Supabase configurado com as migrations aplicadas e os catálogos importados.

Clone o repositório e instale as dependências:

```bash
git clone https://github.com/pauloaraujo028/motor-cotacoes.git
cd motor-cotacoes
npm ci
```

Copie o arquivo de exemplo para `.env.local`.

**Windows PowerShell:**

```powershell
Copy-Item .env.example .env.local
```

**Linux ou macOS:**

```bash
cp .env.example .env.local
```

Antes de iniciar, preencha `.env.local` com as variáveis do seu projeto Supabase. A aplicação web usa `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Operações server-side e alguns scripts também usam `SUPABASE_SERVICE_ROLE_KEY`; essa chave deve permanecer exclusivamente no servidor e nunca pode ter prefixo `NEXT_PUBLIC_`. `SUPABASE_URL` pode ser usado pelos scripts de importação.

`.env.local` é ignorado pelo Git. Não inclua senhas, tokens ou chaves em commits. Os nomes das variáveis estão em `.env.example`, com valores fictícios.

Com o ambiente configurado, inicie a aplicação:

```bash
npm run dev
```

Abra [http://localhost:3000](http://localhost:3000).

## Supabase, migrations e importação

O Supabase CLI usado no projeto é 3.7.0 e pode ser executado sem instalação global:

```bash
npx supabase@3.7.0 --version
npx supabase@3.7.0 link --project-ref <project-ref>
npx supabase@3.7.0 migration list --remote
npx supabase@3.7.0 db push --dry-run --remote
```

Depois de revisar o projeto e o dry-run, aplique migrations somente no ambiente autorizado:

```bash
npx supabase@3.7.0 db push --remote --yes
npx supabase@3.7.0 migration list --remote
```

Não altere migrations já aplicadas; correções devem ser feitas em uma nova migration. A importação oficial também oferece validação sem gravar dados:

```bash
npm run data:import -- --dry-run
```

Para importar no projeto autorizado, confirme a referência antes de executar:

```bash
npm run data:import -- --apply --confirm-project-ref=<project-ref>
```

O importador valida `dados.json` com Zod, respeita dependências e FKs, usa lotes, é idempotente e detecta divergências. Não apaga dados existentes nem sobrescreve silenciosamente configurações administrativas; confira o relatório antes de repetir a importação em bases com alterações próprias.

## Autenticação e perfis

Não há cadastro público. As contas são provisionadas ou criadas por um administrador. Vendedores trabalham apenas com os registros de seu escopo; administradores gerenciam a operação, os catálogos e os usuários.

As credenciais de avaliação serão disponibilizadas separadamente aos avaliadores e não estão neste repositório. Para provisionar usuários de teste no projeto dedicado, configure localmente `AUTH_TEST_ADMIN_*` e `AUTH_TEST_SELLER_*` e execute primeiro o dry-run:

```bash
npm run auth:provision-test-users -- --dry-run
```

O modo `--apply` cria ou atualiza usuários no Supabase e deve ser usado somente no projeto de teste autorizado.

## Rotas

- `/login`: login Supabase, sem cadastro público.
- `/dashboard`: indicadores e negociações no escopo permitido.
- `/negotiations`, `/negotiations/new`, `/negotiations/[id]`: pesquisa e cadastro de clientes, veículos e negociações; cálculo, snapshots e propostas.
- `/funnel`: etapas e eventos comerciais.
- `/admin/users`: gerenciamento de usuários, somente administrador.
- `/admin/config` e `/admin/config/[section]`: regionais, bases, serviços, adicionais, planos e preços, somente administrador.
- `/propostas/[token]`: proposta pública responsiva e imprimível, sem login; expira após sete dias e pode ser revogada.

As configurações de preço são versionadas. Tabelas usadas por cotações são históricas e não devem ser editadas; cadastre outra tabela/vigência para novas condições. Snapshots antigos permanecem inalterados.

## Testes e resultados

Os resultados abaixo correspondem às validações executadas durante o desenvolvimento e à repetição dos testes unitários, da integração com o Supabase e de RLS nesta revisão do README.

| Validação | Resultado registrado |
|---|---|
| Casos oficiais P01–P10 | **10/10 aprovados**, com valores esperados originados de `dados.json`. |
| Testes unitários (`npm test`) | **26 aprovados**, nenhum reprovado. |
| Integração motor/Supabase (`npm run test:quote-engine:supabase`) | **13 aprovados**, incluindo reconstrução do dataset e P01–P10 ao centavo. Reexecutado nesta revisão. |
| Autenticação e RLS (`npm run test:auth:rls`) | Login, papéis, bloqueio anônimo e proteção contra promoção de papel aprovados. Na repetição desta revisão, a checagem de isolamento entre proprietários foi ignorada por não haver registro de outro proprietário no banco; o ciclo de usuário inativo não foi executado. |
| Fluxo comercial E2E | Aprovado na validação da etapa comercial, incluindo cliente, veículo, negociação, P01, P06, numeração e etapas comerciais. O modo de gravação deixa registros de demonstração permanentes. |
| Imutabilidade de snapshots | A tentativa de alteração foi rejeitada e uma nova cotação preservou o snapshot anterior, conforme o fluxo comercial validado. |
| Propostas públicas | Validadas por token, leitura anônima, revogação e expiração no fluxo de integração; a verificação SQL de expiração usa `ROLLBACK`. |
| TypeScript, lint e build | Aprovados na validação final do desenvolvimento. |
| Runtime e navegação | Rotas protegidas verificadas por HTTP e navegação por links no Chrome headless, sem erros `Blocking RouteServer`, `InstantServer` ou `Date.now()`. |

## Executar testes

### Testes sem gravação no Supabase

Os comandos comuns validam cálculos, tipos, lint e build localmente:

```bash
npm test
npx tsc --noEmit
npm run lint
npm run build
```

Os testes a seguir consultam o Supabase, mas não gravam registros na execução padrão:

```bash
npm run test:quote-engine:supabase
npm run test:auth:rls
npm run test:proposal:anon
npm run test:next:runtime
npm run test:next:navigation
```

Esses testes de integração exigem `.env.local` e contas de teste conforme aplicável. `test:auth:rls` também aceita `--with-inactive-cycle`, que desativa temporariamente o vendedor de teste e tenta reativá-lo ao final; use apenas no projeto dedicado e confira o status da conta após o teste.

### Testes que gravam no Supabase

O modo dry-run do fluxo comercial não cria registros:

```bash
npm run test:commercial:supabase -- --dry-run
```

O modo `--apply` cria clientes, veículos, negociações, cotações, snapshots, eventos e propostas identificados como `DEMONSTRAÇÃO PANCORE`. Esses registros comerciais permanecem no banco depois do teste.

```bash
npm run test:commercial:supabase -- --apply
```

O teste final de versionamento administrativo (`npm run test:commercial:final`) também grava registros de demonstração, inclusive uma tabela de preços com vigência futura, faixas e uma cotação. Execute esses comandos apenas no projeto Supabase dedicado ao teste; não use `--apply` ou o teste final em produção. O script de importação com `--apply` também grava dados, mas não remove linhas existentes.

## Deploy na Vercel

O projeto publicado está em [vertice-cotacoes.vercel.app](https://vertice-cotacoes.vercel.app/) e o repositório de origem está no GitHub: [pauloaraujo028/motor-cotacoes](https://github.com/pauloaraujo028/motor-cotacoes).

O projeto Vercel é integrado ao repositório GitHub. Commits enviados à branch de produção disparam uma implantação; pull requests e branches de trabalho podem gerar deployments de preview, conforme as configurações do projeto.

1. No painel da Vercel, importe o repositório GitHub `pauloaraujo028/motor-cotacoes` ou abra o projeto já conectado. Mantenha a raiz do projeto e a configuração padrão de Next.js.
2. Em **Settings → Environment Variables**, configure `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`. Configure `SUPABASE_SERVICE_ROLE_KEY` como variável server-only protegida, sem prefixo público. Não cadastre `AUTH_TEST_*` em Production.
3. No Supabase Auth, defina a URL canônica da aplicação e os redirect URLs para os domínios Vercel usados em produção e nos previews autorizados.
4. Confirme previamente as migrations e os catálogos no projeto Supabase correspondente. Migrations e importação não devem ser executadas como parte do build Vercel.
5. Revise o Preview, incluindo login, permissões de administrador/vendedor, cotação e proposta pública em desktop e celular. Depois, publique pela integração GitHub/Vercel.

A chave de serviço nunca deve ser exposta no bundle do navegador. Credenciais de avaliação devem ser entregues separadamente e não configuradas em um deployment público.

## Decisões e limitações

- Valores monetários são calculados e armazenados em centavos inteiros, sem aritmética monetária de ponto flutuante.
- O motor é independente da interface e o dataset oficial não é duplicado nas páginas.
- Não há integração externa com a API FIPE. Marca, modelo, versão, ano e valor são informados pelo vendedor e confrontados com a lista importada quando aplicável; o código FIPE é opcional.
- Tabelas de preço são versionadas. A configuração usada em cotações é histórica e novas condições devem usar outra tabela/vigência.
- **Renderização:** `cacheComponents` foi desabilitado. A aplicação é predominantemente dinâmica e, com a opção ativada, a navegação das rotas autenticadas encontrou `InstantServer` ao aguardar dados não cacheados da sessão. Com a opção desabilitada, rotas privadas e propostas são renderizadas sob demanda; os dados de sessão e consultas privadas não são compartilhados em cache entre usuários. `partialPrefetching` também foi removido porque depende de `cacheComponents`.
- **Inteligência artificial:** o Codex auxiliou na implementação, revisão técnica, testes, correções e documentação. Sua participação está registrada nos trailers `Co-authored-by` dos commits.
- As capturas do manual representam dados fictícios de demonstração. Contas de avaliação são disponibilizadas separadamente.
