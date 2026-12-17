# Manual de utilização — Vértice Proteção Veicular

## Acesso

Entre em `/login` com a conta criada pelo administrador. A aplicação não oferece cadastro público. Usuários inativos não entram na área autenticada. O menu Administração é exibido apenas para administradores e as ações verificam o papel novamente no servidor.

## Vendedor

### Criar uma negociação

1. Abra **Nova negociação**.
2. Cadastre os dados reais do cliente e do veículo. Informe placa, tipo, marca, modelo, versão, ano, valor FIPE e UF quando disponíveis.
3. Escolha a base comercial e salve. O registro fica associado ao vendedor autenticado.
4. Em **Negociações**, abra o registro para consultar os dados e acompanhar as cotações.

### Calcular e guardar uma cotação

1. No detalhe da negociação, confira os dados usados para o cálculo.
2. Informe os ajustes comerciais disponíveis: plano escolhido, adicionais, cupom e adesão negociada.
3. Solicite o cálculo. A aplicação carrega os catálogos atuais do Supabase e executa o motor no servidor.
4. Confira os planos, mensalidade e participação antes de salvar.
5. Cada salvamento cria uma nova cotação numerada pelo banco. O snapshot preserva o resultado e a configuração naquele momento; não edite o histórico para corrigir uma negociação. Emita outra cotação.
6. Resultados fora da tabela são guardados com o motivo, sem permitir plano escolhido.

### Acompanhar o funil

Em **Funil comercial**, altere a etapa conforme a negociação avança. Ao marcar uma venda como perdida, informe o motivo. A mudança gera um evento de histórico.

### Compartilhar proposta

1. Na cotação válida com plano escolhido, clique em **Gerar proposta pública**.
2. Copie o link imediatamente: o token bruto aparece somente durante a sessão de criação e não pode ser recuperado posteriormente.
3. Abra o link para conferir o documento ou use **Imprimir / salvar em PDF** no navegador.
4. O link não exige login, expira em sete dias e pode ser revogado no detalhe da negociação. Gere um novo link se necessário.

A proposta mostra somente a projeção pública do snapshot. Ela não publica placa, código FIPE, telefone/e-mail do cliente ou identificadores internos.

## Administrador

### Usuários

Em `/admin/users`, crie vendedores, mantenha nome de exibição e WhatsApp comercial e ative/desative perfis. Somente administradores gerenciam usuários e papéis. Não promova a si próprio.

### Catálogos comerciais

Em **Administração → Configurações**:

- **Regionais e UFs:** crie/edite regionais e associe UFs sem duplicar uma UF em outra regional.
- **Bases comerciais:** informe o público e IDs de regionais atendidas.
- **Serviços:** mantenha ID, nome, descrição, tipo e estado ativo.
- **Adicionais:** informe preço em centavos e os IDs de adicionais incompatíveis.
- **Planos:** mantenha tipo, ordem e regionais; registre serviços e adicionais ofertados em cada composição regional. Os valores dos adicionais também são centavos inteiros.
- **Tabelas de preços:** cada nova configuração deve usar um ID próprio, regional, datas de vigência, lista de veículos e adesão padrão. Cadastre as faixas com limites FIPE inclusivos, participação fixa ou percentual em pontos-base, requisito de rastreador e mensalidade por plano.
- **Vigência e histórico:** uma tabela já usada em cotação é histórica e não pode ser alterada. Crie uma nova tabela/vigência para preços futuros. Sobreposições de vigência são permitidas conforme a regra do motor; faixas inclusivas que se sobrepõem são rejeitadas pelo banco.

Valores monetários são informados em centavos inteiros nas telas de configuração. IDs textuais oficiais devem ser copiados sem conversão.

## Operações que exigem cuidado

- Não apague cotações, snapshots ou eventos para “corrigir” histórico.
- Não compartilhe a chave de serviço Supabase. Ela nunca deve ir para o navegador.
- Use dados de teste somente no projeto dedicado. Registros criados pelo E2E são prefixados `DEMONSTRAÇÃO PANCORE`.
- Para indisponibilidade, token expirado ou revogado, peça ao vendedor um novo link. O suporte não consegue reconstruir um token armazenado apenas como hash.
