# Validação, importação e integração do QuoteDataset

As migrations 001–005 já estão aplicadas no Supabase vinculado. A inspeção CLI identificou o alvo como `production`, embora tenha sido descrito como dedicado ao teste. Até essa divergência ser confirmada no Dashboard, use somente consultas `--read-only`. A migration 006 ainda precisa ser revisada/aplicada antes da importação; ela não altera as cinco migrations existentes.

## Preparação local necessária

1. Para validar migration 006 sem tocar no remoto, configure Docker Desktop e Supabase local e execute `npx --yes supabase@3.6.0 init`, revise `supabase/config.toml`, depois `npx --yes supabase@3.6.0 start` e `npx --yes supabase@3.6.0 db reset`.
2. Crie localmente um usuário admin e dois vendedores pelo Auth local. A trigger cria perfis como vendedores; promova um usuário a admin conectado como banco local `postgres`:

   Ao criar usuários Auth, informe `display_name` e `business_whatsapp` em `user_metadata`. O segundo campo é obrigatório para que o perfil do vendedor tenha contato comercial público.

   ```sql
   update public.profiles
      set role = 'admin'
    where id = '<UUID-DO-USUARIO-ADMIN-LOCAL>';
   ```

3. Rode `supabase/tests/schema_security_assertions.sql` como `postgres` local.
4. No início de `supabase/tests/rls_access_assertions.sql`, substitua os três UUIDs de exemplo pelos UUIDs dos perfis locais e execute como `postgres` local. O script cria dados artificiais em transação e termina com `ROLLBACK`; cobre vendedor, usuário inativo, admin, configuração, função de persistência e anon.

O usuário Auth usado para `app.audit.seller_two_id` deve estar ativo no início do script; ele é desativado e reativado somente dentro da transação de teste.

## Imutabilidade e sequência concorrente

Depois de importar dados de teste e emitir uma cotação local pela função confiável:

- `UPDATE` ou `DELETE` em `quotes`, `quote_snapshots`, suas projeções e `negotiation_events` deve falhar com SQLSTATE `55000`.
- `UPDATE`/`DELETE` da tabela de preço usada e alterações nas suas faixas, tetos ou preços por plano também devem falhar com `55000`.
- Para exercitar a sequência concorrente, abra duas sessões `psql` distintas no banco local e execute simultaneamente em ambas:

  ```sql
  select nextval(pg_get_serial_sequence('public.quotes', 'quote_number'));
  ```

  Os números retornados devem ser distintos. Isso consome valores sem criar cotações e pode deixar lacunas, o que é esperado para uma sequence. Com perfis e configurações locais, repita a concorrência chamando `persist_quote_snapshot` para validar também a emissão completa.
- Selecione um `quote_id` local e execute `UPDATE public.quote_snapshots SET payload = payload WHERE quote_id = '<UUID>';`, depois `DELETE FROM public.quote_snapshots WHERE quote_id = '<UUID>';`. Ambos devem falhar com SQLSTATE `55000`; aplique a mesma verificação em um evento de negociação.
- O backend gera 32 bytes com CSPRNG, representa o token como 64 caracteres hexadecimais minúsculos, calcula SHA-256 sobre essa string UTF-8 e envia somente o hash para `publish_quote_proposal`. O token bruto nunca é persistido; `get_public_proposal` normaliza hex para minúsculo antes de validar o hash.

## Importação e integração

`npm run data:import -- --dry-run` valida `dados.json` com o schema Zod e imprime os registros esperados sem carregar variáveis de ambiente, conectar ao Supabase ou escrever. Para a importação efetiva, primeiro confirme migration 006 aplicada no projeto correto; depois use `npm run data:import -- --apply --confirm-project-ref=YOUR_PROJECT_REF`. O script exige `NEXT_PUBLIC_SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` no ambiente server-side, valida que o host do URL corresponda à ref explicitamente confirmada, usa somente `INSERT ... ON CONFLICT DO NOTHING`, pagina leituras e valida a equivalência após carregar. Uma falha pode deixar lotes já inseridos; reexecução é idempotente e não atualiza/apaga configurações existentes.

Após importação autorizada, `npm run test:quote-engine:supabase` reconstrói o dataset do banco e verifica equivalência semântica e casos P01–P10. Ele usa o JSON somente como fonte dos casos e comparação oficial, nunca como dataset de cotação.

## Acesso remoto

Antes de qualquer escrita, confira no Dashboard que o projeto vinculado é o dedicado ao desenvolvimento. O CLI atualmente o rotula como `production`. Evite senhas, tokens e connection strings em comandos ou arquivos versionados. O CLI está disponível via `npx`, sem instalação global.

No PowerShell, a sequência é:

```powershell
npx --yes supabase@3.6.0 migration list --remote
npx --yes supabase@3.6.0 db push --dry-run --remote
```

Confira a linha `Target`, confirme a ref no Dashboard e revise que somente a migration corretiva esperada está pendente. Depois de autorização explícita, aplique interativamente (sem `--yes`):

```powershell
npx --yes supabase@3.6.0 db push --remote
```

Revise a confirmação mostrada pelo CLI antes de responder. O comando não deve incluir `--include-seed`; esta etapa não importa `dados.json`. Após aplicar, confira o histórico:

```powershell
npx --yes supabase@3.6.0 migration list --remote
```

`db push --dry-run --remote` não aplica SQL; `db push --remote` altera o banco e requer confirmação. Para consultar o schema remoto, use `npx --yes supabase@3.6.0 db query --remote --read-only "SELECT ..."`; não use o modo read-only com scripts `DO`/`SET` ou testes que escrevem. A referência atual explica o modo somente leitura do `db query` ([CLI db query](https://supabase.com/docs/reference/cli/supabase-db-remote), [migrations](https://supabase.com/docs/guides/local-development/database-migrations)).

## Limitações da validação nesta etapa

Os testes comportamentais com `SET ROLE`, snapshots reais e sequência concorrente não foram executados no remoto: ele está rotulado como `production`, não há perfis nem dados, e avançar deixaria estado residual (sequências não respeitam rollback). As consultas remotas realizadas foram somente leitura. A migration 006 e importação ainda não foram aplicadas. O dry-run local passou e não conectou ao banco.
