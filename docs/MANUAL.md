# Manual de Utilização — Vértice Proteção Veicular

## 1. Apresentação

O Motor de Cotações Vértice apoia a operação comercial de proteção veicular. Ele reúne clientes, veículos e negociações, calcula opções de cobertura conforme os catálogos e as tabelas vigentes e permite acompanhar cada oportunidade até sua conclusão.

As cotações são calculadas no servidor e preservadas em snapshots. Uma proposta comercial pode ser compartilhada por link público, com validade limitada e conteúdo derivado da cotação registrada.

## 2. Acesso ao sistema

- **Aplicação publicada:** não há endereço de produção registrado neste projeto. O domínio será informado aos avaliadores quando a publicação for concluída.
- **Execução local:** `http://localhost:3000`, após configurar o ambiente e iniciar o projeto com `npm run dev`.
- **Login:** acesse `/login` e entre com o e-mail e a senha da conta provisionada. Não há cadastro público.
- **Credenciais de avaliação:** serão disponibilizadas separadamente aos avaliadores. Este repositório e este manual não incluem senhas.

Administradores consultam e gerenciam a operação e os catálogos. Vendedores acessam apenas os registros permitidos para sua conta e não podem administrar configurações ou usuários. Usuários inativos não acessam a área autenticada.

![Tela de login Vértice](images/01-login.png)

*Tela de acesso. A imagem usa conteúdo demonstrativo.*

## 3. Dashboard

O dashboard apresenta o total de negociações, as que estão em andamento, as vendas realizadas e a taxa de conversão, além das negociações atualizadas recentemente. Para vendedores, os indicadores seguem o escopo de suas negociações; para administradores, a visão é consolidada.

Use a navegação lateral para abrir negociações, iniciar um cadastro, acessar o funil e, quando permitido, entrar na administração. Selecione uma negociação recente para abrir seus detalhes.

![Dashboard comercial](images/02-dashboard.png)

*Indicadores e negociações recentes em uma conta de demonstração.*

## 4. Criando uma negociação

1. Abra **Nova negociação**.
2. Selecione um cliente disponível para sua conta ou escolha cadastrar um novo. Para um cliente novo, informe nome completo, celular e e-mail.
3. Preencha a placa, o tipo de veículo, a marca e o modelo com a versão completa. O sistema oferece sugestões de marcas e de versões do catálogo; também é possível digitar os dados manualmente.
4. Informe o ano modelo, quando disponível, e o valor FIPE em reais. O código FIPE é opcional e não há consulta a uma API externa.
5. Selecione a UF de circulação e a base comercial.
6. Clique em **Criar negociação**. A negociação fica associada ao vendedor autenticado e sua tela de detalhes é aberta.

Em **Negociações**, é possível pesquisar por cliente, placa, marca ou modelo e filtrar por etapa, período e responsável, conforme as permissões da conta. Selecione uma linha para consultar a negociação, seu histórico e as cotações.

![Lista de negociações](images/03-negociacoes.png)

*Pesquisa e acompanhamento das negociações no escopo da conta.*

![Cadastro de cliente e veículo](images/04-nova-negociacao.png)

*Formulário de nova negociação. Os dados exibidos são demonstrativos.*

## 5. Realizando uma cotação

1. Abra os detalhes da negociação e clique em **Calcular planos disponíveis**. A aplicação usa a configuração atual do Supabase, a data da cotação e os dados do veículo.
2. Compare os planos apresentados. Cada opção informa a mensalidade original, a adesão, a participação e os serviços incluídos. Quando aplicável, o sistema indica a exigência de rastreador.
3. Marque somente os adicionais disponíveis para cada plano. Conflitos entre adicionais são rejeitados pelo motor.
4. Se desejar, escolha um cupom de 5%, 10% ou 15%. O desconto incide sobre a mensalidade com adicionais; não altera a adesão nem a participação.
5. Informe a adesão combinada por plano, se houver negociação. A adesão original permanece registrada e a mensalidade não é alterada por esse ajuste.
6. Selecione o plano escolhido e clique em **Recalcular valores**. Os valores personalizados são recalculados no servidor.
7. Confira o resultado e clique em **Salvar snapshot da cotação**. O banco atribui o número sequencial.

Se o veículo não for encontrado na lista, estiver fora do limite de ano, não tiver uma faixa aplicável ou superar o teto da categoria, o sistema apresenta o motivo de não cobertura. Esse resultado pode ser salvo como cotação fora da tabela, sem plano escolhido. Não é possível gerar proposta pública para uma cotação sem cobertura e sem plano selecionado.

O histórico da negociação exibe as cotações anteriores. Cada snapshot preserva os dados de entrada, os planos e os valores calculados, os serviços e adicionais, descontos, adesão, participação, rastreador, vigência, responsável, validade e versão do motor. O histórico não é editável; para corrigir uma condição comercial, emita outra cotação.

![Comparação de planos e composição da cotação](images/05-cotacao.png)

*Comparação de planos, serviços, adicional, cupom e adesão em uma cotação de demonstração.*

## 6. Gerando uma proposta comercial

1. Na cotação válida com plano escolhido, selecione **Gerar proposta pública**.
2. Copie o link apresentado no momento da criação e compartilhe-o com o cliente. O token completo não pode ser recuperado depois.
3. O destinatário abre a proposta diretamente, sem login. A página apresenta o número da cotação, os dados comerciais do veículo, os planos, valores, serviços, validade e contato comercial do vendedor.
4. Para imprimir ou salvar em PDF, use **Imprimir ou salvar em PDF** e escolha a opção correspondente no navegador.
5. Para invalidar o link antes do vencimento, use **Revogar link** nos detalhes da negociação. Links expirados ou revogados deixam de exibir a proposta.

O link vence sete dias após a data da cotação. A proposta é uma projeção pública do snapshot e não apresenta placa, código FIPE, contatos privados do cliente ou identificadores internos.

![Proposta pública em desktop](images/06-proposta.png)

*Proposta pública com dados de demonstração.*

![Proposta pública em dispositivo móvel](images/07-proposta-mobile.png)

*Visualização responsiva da proposta em tela móvel.*

## 7. Funil comercial

O funil organiza as negociações nestas etapas:

- **Novo lead**
- **Cotação**
- **Em negociação**
- **Venda**
- **Perdida**

Abra um cartão para acessar a negociação. Em **Mover no funil**, selecione a nova etapa e clique em **Atualizar etapa**. Ao marcar uma oportunidade como perdida, informe o motivo solicitado. As alterações geram eventos no histórico comercial.

![Funil comercial](images/08-funil.png)

*O quadro apresenta as oportunidades por etapa no escopo da conta.*

## 8. Área administrativa

Somente administradores acessam **Administração**. As alterações nos catálogos alimentam novas cotações; snapshots existentes preservam os valores usados quando foram gerados.

- **Regionais e UFs:** mantenha as regionais e suas UFs atendidas.
- **Bases comerciais:** cadastre as bases e associe as regionais atendidas.
- **Serviços:** mantenha os serviços disponíveis e suas descrições.
- **Adicionais e conflitos:** informe os adicionais, os preços em centavos e os conflitos que impedem sua seleção simultânea.
- **Planos e composição regional:** configure as regionais atendidas e os serviços e adicionais que compõem cada plano.
- **Tabelas de preços e vigências:** configure regional, vigência, lista de veículos, teto por categoria, faixas FIPE inclusivas, adesão, participação fixa ou percentual, rastreador e mensalidade por plano. Os valores monetários são informados em centavos inteiros.
- **Histórico de preços:** não altere tabelas já usadas em cotações. Para atualizar preços, crie uma nova tabela com outra vigência. A regra do motor determina qual tabela aplicável prevalece quando houver sobreposição de vigências.
- **Usuários e permissões:** crie vendedores e mantenha nome de exibição, WhatsApp comercial e status ativo. Administradores controlam os papéis; não é possível alterar o próprio papel pela tela.

![Configurações administrativas](images/09-administracao.png)

*Catálogos administrativos disponíveis para uma conta de administrador.*

![Gestão de usuários](images/10-usuarios.png)

*Cadastro e controle de acesso de vendedores. Os dados exibidos são demonstrativos.*

## 9. Exemplo prático — caso oficial P01

O P01 é um caso oficial de conferência de `dados.json`. O `playbook.md` define as regras de identificação, vigência, cobertura, participação, adesão, validade e snapshot usadas para conferir o resultado.

### Dados de entrada

| Campo | Valor |
|---|---|
| Data da cotação do caso | 14/12/2026 |
| Base | `ligados-internos` |
| UF | SP |
| Tipo | Carro |
| Marca | Hyundai |
| Modelo e versão | Creta Attitude 1.6 16V Flex Aut. |
| Ano modelo | 2018 |
| Valor FIPE | R$ 77.829,00 |
| Plano escolhido | Principal |

### Como reproduzir

1. Em **Nova negociação**, cadastre um cliente de demonstração e use os dados de veículo da tabela. Placa, nome, celular e e-mail são necessários ao cadastro da aplicação, mas não fazem parte da entrada do caso P01 nem afetam o resultado do motor.
2. Selecione a base **Ligados Internos** e informe UF **SP**, tipo **Carro**, marca, modelo e versão, ano modelo e valor FIPE indicados acima.
3. Abra a negociação e clique em **Calcular planos disponíveis**. Para a reprodução exata do caso automatizado, a data de entrada do motor é `2026-12-14`; a interface usa a data atual e não oferece retrodatação. Na data do caso e na configuração oficial registrada, a tabela aplicável é `sudeste-2026-09-30`.
4. Confirme os dois planos e selecione **Principal**. Não marque adicionais, não aplique cupom e mantenha a adesão original.
5. Salve a cotação e compare os resultados abaixo. O teste oficial automatizado usa a data de entrada P01; no uso manual, os mesmos valores dependem de a configuração correspondente permanecer vigente e inalterada.

### Resultado esperado

| Resultado | Valor esperado |
|---|---|
| Status | Com cobertura |
| Regional / tabela | Sudeste / `sudeste-2026-09-30` |
| Categoria / faixa FIPE | Carro / R$ 70.000,01 a R$ 80.000,00 |
| Participação | 7% da FIPE = R$ 5.448,03 |
| Rastreador | Não exigido |
| Adesão original e final | R$ 249,99 |
| Validade do caso | Até 21/12/2026 |
| Essencial | Mensalidade R$ 275,05; 19 serviços; sem adicional; não escolhido |
| Principal | Mensalidade R$ 329,05; 21 serviços; sem adicional; escolhido |

Os valores acima são transcritos do resultado esperado oficial P01. A data, a tabela, a faixa e a validade devem ser consideradas ao conferir o teste; a cotação manual usa a data corrente da aplicação.

## 10. Segurança e integridade

- **Autenticação:** o Supabase Auth controla a sessão. Não há cadastro público de administradores; contas são provisionadas ou criadas por um administrador.
- **Perfis e autorização:** o servidor verifica papel e status ativo. Vendedores veem somente os próprios registros; administradores têm acesso administrativo conforme suas permissões.
- **RLS:** políticas PostgreSQL aplicam o escopo de acesso também no banco. A interface não substitui essas verificações.
- **Cálculo no servidor:** entradas são validadas e os preços são carregados da configuração Supabase; o navegador não define valores de preço autoritativos.
- **Snapshots:** a cotação e seu histórico são preservados. Mudanças futuras de catálogos não recalculam cotações antigas.
- **Propostas públicas:** o banco armazena o hash do token, não o token em claro. A leitura anônima passa pela função que valida o token, a validade e a revogação e retorna somente a projeção pública.
- **Segredos:** nunca compartilhe a chave de serviço, senhas ou tokens em documentação, capturas de tela ou repositórios.

## 11. Decisões técnicas e limitações

- A aplicação usa **Next.js 16 App Router** e **TypeScript**. O motor de cálculo é independente da interface e valida dados com Zod.
- **Supabase PostgreSQL e Supabase Auth** armazenam catálogos, usuários, negociações, cotações, snapshots e propostas; RLS reforça a autorização.
- Valores monetários são calculados e persistidos em **centavos inteiros**. O arredondamento de participação percentual e cupom segue o playbook.
- Não há integração com API da FIPE. O vendedor informa o valor e os dados do veículo; o código FIPE é opcional.
- As tabelas de preço são versionadas. Tabelas usadas em cotações são históricas; novas condições devem ser cadastradas em nova tabela/vigência.
- O **Codex** foi utilizado como assistente de desenvolvimento, revisão e preparação de testes. A autoria humana permanece nos commits junto aos trailers de coautoria.
- Validações registradas durante o desenvolvimento: **26 testes unitários** aprovados, **13 testes do motor com Supabase** aprovados, verificações de RLS, TypeScript, lint e build aprovadas. Também passaram verificações HTTP de rotas protegidas e navegação por links em Chrome headless. O caso automatizado P01–P10 integra a suíte do motor.
- **Limitação de publicação:** este manual não registra uma URL de produção, pois o deploy não foi executado neste repositório. Credenciais de avaliadores devem ser fornecidas separadamente.
