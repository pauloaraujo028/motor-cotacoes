# Vértice Proteção Veicular — Motor de Cotações

Aplicação full stack para gestão comercial e cálculo de cotações de proteção veicular. O sistema usa os dados oficiais de `dados.json` como importação inicial; em execução, as novas cotações carregam as configurações do Supabase. O motor TypeScript é independente da interface e as regras de negócio estão documentadas em `playbook.md`.

> **[📘 Abrir o Manual de Utilização](docs/MANUAL.md)** — instruções para vendedores e administradores, exemplo oficial P01 e capturas reais da aplicação.

## Stack

- Next.js 16 App Router e React 19
- TypeScript
- Supabase PostgreSQL, Auth e Row Level Security
- Tailwind CSS 4 e componentes no estilo shadcn/ui
- Zod para validação de entradas e estruturas

## Arquitetura

- `src/lib/quote-engine/`: dataset tipado, identificação do veículo, seleção de tabela e cálculos em centavos inteiros.
- `src/lib/supabase/quote-dataset.server.ts`: adaptador server-side paginado que reconstrói e valida `QuoteDataset`.
- `src/app/actions/`: Server Actions para autenticação, fluxo comercial, propostas e configurações administrativas. A autorização é repetida no servidor e o banco aplica RLS.
- `supabase/migrations/`: onze migrations aplicadas no projeto dedicado de desenvolvimento; criam catálogos, CRM, snapshots, propostas, políticas e funções.
- `scripts/` e `tests/`: importação idempotente, verificações de integração e testes do motor.

Cada cotação preserva a entrada, resultado, versão do motor e os dados usados em snapshot JSONB imutável, além de projeções relacionais. Propostas públicas são derivadas desse snapshot; o banco guarda somente o hash do token e a leitura anônima passa pela função SQL validada por token, validade e revogação.

## Requisitos

Use uma versão de Node.js suportada pelo Next.js 16.5.2 e npm. O banco Supabase deve ter as migrations aplicadas e os catálogos importados antes do uso comercial.

## Instalação local

```bash
npm install
Copy-Item .env.example .env.local
npm run dev
```

Edite `.env.local` com as credenciais do seu projeto Supabase. `.env.local` é ignorado pelo Git. A chave `SUPABASE_SERVICE_ROLE_KEY` só pode existir no ambiente do servidor e scripts locais; nunca use o prefixo `NEXT_PUBLIC_` nela. Não inclua senhas de teste no repositório.

As variáveis esperadas estão listadas em `.env.example`. A aplicação web precisa de `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY`; as rotinas server-side que persistem cotações, publicam propostas ou importam configuração também precisam da `SUPABASE_SERVICE_ROLE_KEY`. `SUPABASE_URL` é uma alternativa para scripts de importação.

## Supabase e migrations

Vincule localmente o CLI ao projeto apropriado:

```bash
npx supabase@3.7.0 link --project-ref <project-ref>
npx supabase@3.7.0 migration list --remote
npx supabase@3.7.0 db push --dry-run --remote
```

Depois de revisar o dry-run, aplique migrations somente ao projeto autorizado:

```bash
npx supabase@3.7.0 db push --remote --yes
npx supabase@3.7.0 migration list --remote
```

`--yes` confirma uma alteração remota; confira sempre o nome e a referência do projeto antes de usá-lo. Não edite migrations já aplicadas: crie uma migration corretiva nova.

## Importação oficial

Configure no `.env.local` uma chave de serviço e o URL do projeto. Valide sem gravar:

```bash
npm run data:import -- --dry-run
```

Para executar a importação inicial/reconciliação idempotente, confirme o alvo e rode:

```bash
npm run data:import -- --apply --confirm-project-ref=<project-ref>
```

O importador valida o JSON com Zod, respeita FKs e lotes, detecta divergências e não remove configurações. Revise o relatório antes de executar novamente em ambientes com alterações administrativas.

## Autenticação e perfis

Não há cadastro público de administradores. Um administrador cria ou provisiona vendedores por ação protegida; papéis são geridos no painel. Para contas de teste, preencha as variáveis `AUTH_TEST_ADMIN_*` e `AUTH_TEST_SELLER_*` localmente, execute primeiro `npm run auth:provision-test-users -- --dry-run` e siga o comando com `--apply --confirm-project-ref=...` apenas no projeto dedicado. Os valores de demonstração nunca devem ser commitados.

## Rotas

- `/login`: autenticação Supabase.
- `/dashboard`: visão da operação, sob o escopo de RLS.
- `/negotiations`, `/negotiations/new`, `/negotiations/[id]`: clientes, veículos, negociação, cálculo, snapshots e propostas.
- `/funnel`: etapas e eventos comerciais.
- `/admin/users`: gerenciamento de usuários, somente admin.
- `/admin/config` e `/admin/config/[section]`: regionais, bases, serviços, adicionais, planos e preços, somente admin.
- `/propostas/[token]`: documento público responsivo e imprimível, sem login. Expira após sete dias e pode ser revogado.

Administrações de preços são versionadas: configurações associadas a cotações não podem ser alteradas. Crie outra tabela com uma nova vigência para preços futuros. Cotações e snapshots antigos preservam o estado original.

## Testes e qualidade

```bash
npm test
npm run test:quote-engine:supabase
npm run test:auth:rls
npm run test:commercial:supabase -- --dry-run
npm run test:commercial:supabase -- --apply
npm run test:commercial:final
npm run test:proposal:anon
npm run test:next:runtime
npm run test:next:navigation
npx tsc --noEmit
npm run lint
npm run build
git diff --check
```

Os testes Supabase exigem `.env.local`. O script comercial `--apply` cria registros marcados como demonstração e preserva snapshots. O teste final também cria uma tabela de preço de demonstração com vigência futura e uma cotação imutável; execute somente no projeto de desenvolvimento autorizado. O teste de expiração usa uma transação SQL com `ROLLBACK`.

## Deploy na Vercel

1. Crie um projeto Vercel conectado ao repositório e mantenha o diretório raiz do Next.js.
2. Configure `NEXT_PUBLIC_SUPABASE_URL` e `NEXT_PUBLIC_SUPABASE_ANON_KEY` nos ambientes desejados. Configure `SUPABASE_SERVICE_ROLE_KEY` como variável server-side protegida, sem prefixo público. Não configure senhas de teste no deploy público.
3. No Supabase Auth, ajuste a URL do site e os redirect URLs para os domínios de preview e produção usados pelo projeto. Desative cadastro público se a política de acesso exigir usuários provisionados.
4. Aplique e confira migrations no projeto correto antes do deploy. A importação inicial deve ser validada em dry-run e executada apenas no banco designado.
5. Rode o build e a validação no ambiente preview; depois revise RLS, login, proposta pública e cookies nos domínios finais.
6. Faça o deploy pelo fluxo do time. Nenhum deploy é executado por este repositório automaticamente por estes comandos.

## Decisões e limitações

- Valores monetários ficam em centavos inteiros; o motor e o dataset oficial não são duplicados em páginas.
- Não há integração externa com a API FIPE. Marca, modelo, versão, ano e valor são informados pelo vendedor e confrontados com a lista importada quando aplicável.
- A UI administrativa grava configurações reais e preserva tabelas usadas; a tela de preços opera por nova versão, faixa e valores em centavos.
- O teste automatizado cobre cálculo, RLS, persistência, proposta, versionamento e leitura pública. A expiração é testada em SQL transacional; testes visuais de navegador dependem de execução manual nos breakpoints suportados.
- Os registros fictícios do teste comercial são marcados `DEMONSTRAÇÃO PANCORE`; não são clientes reais.
