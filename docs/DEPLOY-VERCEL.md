# Preparação de deploy na Vercel

Este documento prepara a publicação; não foi feito deploy nem push ao GitHub.

## Antes de conectar

1. Revise e faça commit das alterações no branch de entrega pelo fluxo do projeto.
2. Confirme que as migrations necessárias foram aplicadas no projeto Supabase de produção e que `npx supabase migration list --remote` não mostra divergências.
3. Confirme a política de cadastro do Supabase Auth. O projeto usa contas provisionadas, sem autoinscrição pública.
4. Não inclua `.env.local`, chaves, senhas de demonstração, tokens de proposta ou dados de clientes nos commits.

## Configuração Vercel

1. Importe o repositório existente no painel da Vercel e mantenha a raiz do projeto.
2. Use os comandos padrão do projeto: install via npm, build `npm run build`, saída gerenciada pelo Next.js.
3. Cadastre as variáveis por ambiente (Development, Preview, Production) conforme necessário:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` como variável server-only protegida, sem prefixo público.
4. Não cadastre `AUTH_TEST_*` no ambiente de produção. Não use esses usuários em Preview aberto ao público.
5. Configure no Supabase Auth a URL canônica e redirect URLs para o domínio de produção e previews que precisem autenticar.
6. Faça primeiro um Preview e confira login, acesso de vendedor/admin, criação de cotação, política de cookies e proposta pública em celular e desktop.
7. Promova para produção somente após aprovação do Preview e verificação do projeto Supabase selecionado.

## Atualizações de banco

Vercel não deve aplicar migrations durante o build. Revise e execute-as separadamente com Supabase CLI, vinculando o projeto esperado, conferindo dry-run e usando `--yes` apenas com autorização para aquele alvo. Migrations aplicadas são imutáveis; correções devem usar nova migration.

## Pós-deploy

- Acesse `/login` e confirme redirecionamento e sessão.
- Como vendedor, confirme que negociações de outras pessoas e configurações administrativas não aparecem.
- Como administrador, confirme o menu administrativo e operações de catálogo.
- Emita uma cotação de teste controlada e confira número, snapshot e versão da configuração.
- Gere proposta, abra o link em janela anônima, confira os campos públicos e revogue o token.
- Remova ou desative dados/contas de demonstração conforme as regras do projeto, sem apagar snapshots ou eventos históricos.
