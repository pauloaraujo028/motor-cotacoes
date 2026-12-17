# Teste prático: motor de cotações

Desenvolvedor(a) Full Stack Júnior · entrega até **quinta-feira, 17/12 às 19h**

Este arquivo tem tudo o que o teste pede, em texto corrido. Foi escrito pra você entregar à sua IA
(Claude Code, Codex, Cursor…) junto com o `dados.json`. O manual em PDF traz o mesmo conteúdo,
resumido e com imagens.

---

## 1. Em uma frase

Construa um sistema que **emite uma negociação de proteção veicular**: o vendedor cadastra o
cliente e o veículo, cota os planos com as tabelas de preço reais e gera uma proposta bonita, com
a marca de uma seguradora.

## 2. O ramo, em quatro palavras

Uma associação de proteção veicular cobra do associado:

- **mensalidade**: o valor do mês, que depende do plano, do valor FIPE do veículo e da região;
- **adesão**: paga uma vez, na entrada;
- **participação**: o que o associado paga se tiver um evento (batida, roubo…), fixa ou um
  percentual do valor FIPE.

**Plano** é um pacote de serviços (roubo e furto, colisão, assistência 24h…). **Adicional** é um
serviço extra, com preço próprio, que soma na mensalidade.

## 3. Como avaliamos

- **O projeto deve ser construído com IA.** É obrigatório: os commits precisam ter o Claude ou o
  Codex como autor ou coautor.
- **A avaliação mede mais a sua análise de produto do que a sua experiência com código.** Queremos
  ver como você entende o problema, organiza o fluxo de quem vende e toma decisões.
- **Mesmo assim, o sistema precisa funcionar de verdade:** segurança básica e **todo botão com
  ação**. **Protótipo não é aceito** (tela de mentira, botão que não faz nada, dado fixo no código).
- **Criar a marca da seguradora** (nome e identidade) é um diferencial.

O que reprova:

| | Reprova quando |
|---|---|
| Entrega | não entregou app, repositório e manual |
| Abre | o link não abre numa aba anônima, ou o acesso enviado não entra |
| Negociação | não dá pra ir do cliente até a proposta sem travar |
| Casos | algum caso de conferência não bate ao centavo |
| Botões | tem botão sem ação ou tela de mentira |
| Segurança | entra sem login, ou tem chave secreta no código |
| IA | os commits não têm o Claude ou o Codex |

O visual vale de 0 a 2 em cada um: a proposta tem cara de documento · funciona no celular ·
as telas são consistentes · o fluxo foi pensado pra quem vende.

## 4. O que o sistema faz: emitir uma negociação

A **negociação** é o registro de uma venda em andamento: **cliente + veículo + cotação +
proposta**, numa etapa do funil. O caminho:

1. **Nova negociação.** Cliente (nome, celular, e-mail) e veículo (placa, tipo, marca, modelo,
   ano, valor FIPE e o estado onde ele circula).
2. **Cotar.** O sistema mostra os planos disponíveis lado a lado, com mensalidade, adesão,
   participação e os serviços de cada um (seção 7).
3. **Ajustar.** O vendedor escolhe o plano, marca adicionais, aplica cupom e, se quiser, combina
   outra adesão.
4. **Gerar a cotação.** Ela ganha um número e é gravada como um retrato: não muda mais, mesmo que
   a tabela mude depois.
5. **Proposta.** Um link público (sem login) com a marca da seguradora, que abre bem no celular e
   pode ser enviado ao cliente pelo WhatsApp.
6. **Funil.** A negociação aparece no funil, numa etapa (sugestão: Novo lead → Cotação → Em
   negociação → Venda ou Perdida), e o vendedor move entre as etapas.

Veículo **fora da tabela** (acima do teto, sem cobertura…) também é gravado, sem planos, com o
motivo.

## 5. Menus sugeridos

É assim que o sistema que a gente usa organiza o comercial. Pode mudar, se fizer sentido.

- **Início**: o resumo do dia (negociações abertas, propostas enviadas, vendas).
- **Negociações**: Funil e Nova negociação.
- **Cotações**: o histórico, com a proposta de cada uma.
- **Configuração** (só administrador): Regionais, Bases, Serviços, Adicionais, Planos, Tabelas de
  preços e Usuários.

O que tem que ser **editável** na Configuração: regionais e os estados de cada uma; bases e as
regionais que cada base atende; serviços; adicionais e preços; planos (o que cada um inclui em cada
regional e os adicionais que oferece); tabelas de preço (vigência e os valores de cada faixa).
A lista de veículos pode ficar só importada, sem tela de edição.

## 6. Os dados

O `dados.json` traz as tabelas que a operação usa hoje: 5 regionais, 8 bases, 6 categorias, 26
serviços, 5 adicionais, 3 planos, 6 tabelas de preço com 298 faixas e as listas de veículos
(cerca de 16 mil modelos). Carregue tudo no banco: quem avaliar vai cotar assim que abrir.

- Dinheiro é sempre inteiro, **em centavos** (`24999` = R$ 249,99).
- Datas são `AAAA-MM-DD`.
- Os nomes entre crases nas regras são campos do `dados.json`.

**FIPE.** Pra buscar marca, modelo, ano e valor, use a API pública
`https://fipe.parallelum.com.br/api/v2` (sem chave, com limite de uso). Deixe também digitar o
valor à mão: a API às vezes recusa por excesso de pedidos.

## 7. As regras do cálculo

A cotação recebe:

| Campo | O que é |
|---|---|
| `data` | o dia da cotação |
| `base` | a base (equipe de vendas) de quem está cotando |
| `uf` | o estado onde o veículo circula |
| `tipo` | `carro`, `moto` ou `caminhao` |
| `marca`, `modelo`, `ano_modelo` | o veículo, escrito como a tabela FIPE escreve |
| `valor_fipe_centavos` | o valor FIPE do veículo |
| `plano` | o plano que o cliente escolheu (opcional) |
| `adicionais` | os adicionais marcados, por plano (opcional) |
| `adesoes` | adesão combinada com o cliente, por plano (opcional) |
| `cupom_pct` | cupom de desconto: 5, 10 ou 15 (opcional) |

E devolve uma de três respostas: **erro** (não dá pra cotar), **fora da tabela** (o veículo é
conhecido mas não tem preço) ou **ok** (com os planos e os valores).

### A regional

**R1.** A regional sai do **estado de circulação** (`uf`). Cada estado pertence a uma regional só
(`regionais[].ufs`). Maiúscula ou minúscula tanto faz. Estado fora de qualquer regional: erro
`uf_sem_regional`.

**R2.** Sem estado, só dá pra cotar se a base trabalha com **uma regional só**: vale ela. Se
trabalha com mais de uma, é erro `uf_obrigatoria` ("Escolha o estado de circulação").

**R3.** A base precisa ter a regional habilitada (`bases[].regionais`). Se não tiver: erro
`regional_fora_da_base`. Base que não existe: erro `base_inexistente`.

### A tabela de preços

**R4.** Cada regional tem tabelas com vigência. Vale a tabela da regional em que
`vigente_de ≤ data ≤ vigente_ate` (as duas pontas valem; `vigente_ate` vazio = sem fim). Se mais de
uma servir, vale a de `vigente_de` mais recente. Nenhuma: erro `sem_tabela_vigente`.
O Sudeste tem duas: uma de 18/09 a 29/09/2026 e a atual, desde 30/09/2026.

### A categoria do veículo

**R5.** O `tipo` diz em quais categorias o veículo pode cair: `carro` → `carro`, `importado`,
`caminhonete_especial` ou `van`; `moto` → `moto`; `caminhao` → direto pra `caminhao`, sem consultar
lista.

**R6.** Cada tabela tem a sua **lista de veículos** (`tabelas[].lista_de_veiculos` aponta pra
`listas_de_veiculos`). Vale a lista da tabela escolhida na R4.

**R7.** Antes de comparar, marca e modelo são **normalizados**: tira acento, passa pra maiúscula e
apaga tudo que não for letra ou número. `"VW - VolksWagen"` vira `VWVOLKSWAGEN`;
`"Toro Freedom 2.0 16V"` vira `TOROFREEDOM2016V`. A lista é normalizada do mesmo jeito.

**R8.** Na lista, cada marca de cada categoria tem **versões** (o nome exato do modelo) e
**famílias** (o começo do nome). O veículo é procurado nas categorias da R5, só na marca dele:
1. uma **versão** igual ao modelo vence qualquer família;
2. senão, uma **família** pela qual o modelo começa; se mais de uma servir, vence a mais longa;
3. se ainda empatar entre categorias, vence a de menor `desempate` em `categorias`.

Não achou: **fora da tabela**, motivo `nao_coberto` ("Sem plano disponível para esse veículo").
Exemplo: VW "T-Cross Sense 200 TSI…" cai em `caminhonete_especial` pela família `T-CROSS`; VW
"Gol City (Trend)…" cai em `carro` pela família `GOL`. Marca que não está na lista não tem plano.

**R9.** A marca pode ter um **ano mínimo** na categoria (`ano_minimo`). Veículo mais velho: **fora
da tabela**, motivo `ano_nao_coberto`, informando o ano a partir do qual cobre. Sem ano informado,
não confere.

### A faixa e o teto

**R10.** A faixa é procurada entre as faixas **da categoria** na tabela. O valor FIPE cai na faixa em
que `fipe_de_centavos ≤ valor ≤ fipe_ate_centavos`: as duas pontas são da faixa. Categoria sem
nenhuma faixa na tabela: **fora da tabela**, motivo `sem_faixa` (hoje, van e caminhão).

**R11.** O **teto** da categoria é o maior `fipe_ate_centavos` dela (`teto_centavos` traz pronto).
Valor acima do teto: **fora da tabela**, motivo `acima_do_teto`, informando o teto. Não existe
"cotar pelo teto".

### Os planos

**R12.** Aparecem os planos que têm **mensalidade na faixa** (`faixas[].mensalidades`) **e** atendem a
regional (`planos[].regionais`), na ordem de `planos[].ordem`. Hoje: carro → Essencial e Principal;
importado e caminhonete → só Principal; moto → só Motocicleta.

**R13.** Faixa sem nenhum plano: erro `sem_plano_na_faixa`. O `plano` escolhido precisa estar entre
os que apareceram; senão, erro `plano_indisponivel`.

### Adesão, participação e rastreador

**R14.** A **adesão de tabela** é a `adesao_centavos` da faixa; se estiver vazia, a
`adesao_padrao_centavos` da tabela. É a mesma pra todos os planos.

**R15.** A **participação** é uma só pra cotação, igual em todos os planos, e vem da faixa:
`fixa` é o valor em centavos; `percentual` é `bps` centésimos de por cento **do valor FIPE**
(700 bps = 7%): `valor FIPE × bps ÷ 10.000`, arredondado pela R17.
Exemplo: 7% de R$ 77.829,00 = R$ 5.448,03.

**R16.** O **rastreador** (`cobra_rastreador`) só informa se a faixa exige rastreador. Não tem preço.

**R17.** **Arredondamento:** só há divisão na participação percentual e no cupom, e os dois
arredondam **meio centavo pra cima**. Exemplo: 7% de R$ 25.801,50 = 1.806,105 → R$ 1.806,11.

### Serviços e adicionais

**R18.** Os **serviços** de um plano são a composição dele **naquela regional**
(`planos[].composicao[regional].servicos`), na ordem da lista. Cada item mostra o nome do serviço e,
se houver, o `detalhe`: "Guincho/Reboque (…) — 500km de ida e 500km de volta". A composição muda
por regional: o Essencial do Sudeste não tem "Carro reserva: 7 dias" nem "Para-brisa: 50%".

**R19.** Os **adicionais oferecidos** num plano são os da composição dele na regional
(`composicao[regional].adicionais`), com o preço que está ali. Adicional fora da composição não
aparece nem pode ser marcado (marcar um que não existe é ignorado).

**R20.** Adicional marcado **soma o preço na mensalidade final** daquele plano. A mensalidade de
tabela (original) não muda, e a adesão também não. Cada plano tem os seus marcados.

**R21.** Dois adicionais que **se excluem** (`conflita_com`) não podem ir juntos no mesmo plano:
erro `adicionais_conflitantes`.

### Desconto e valores combinados

**R22.** **Cupom** (`cupom_pct`: 5, 10 ou 15) dá desconto na **mensalidade final de todos os planos**,
já com os adicionais: `final = (mensalidade de tabela + adicionais) × (100 − cupom) ÷ 100`, meio
centavo pra cima. Nunca mexe na adesão nem na participação. Outro percentual: erro
`entrada_invalida`. Exemplo: 10% em R$ 264,67 = 238,203 → R$ 238,20.

**R23.** A **adesão pode ser combinada** com o cliente, plano a plano, com qualquer valor de zero pra
cima. A de tabela fica guardada como **original** e a combinada como **final**. A adesão da cotação
é a do plano escolhido; sem plano escolhido, a de tabela.

**R24.** A **mensalidade não é editável**: é sempre a da tabela, mais adicionais, menos cupom.

### Validade e gravação

**R25.** A proposta é **válida até a data da cotação + 7 dias**.

**R26.** Gerar a cotação **grava um retrato que nunca muda**: número sequencial, data e hora, quem
cotou, regional, tabela, faixa, categoria, veículo e valor FIPE; adesão (original e final) e
participação; e, por plano: nome, serviços (como texto), adicionais (nome, preço, marcado ou não),
mensalidade original, cupom, mensalidade final, adesão original e final, e qual foi o escolhido.
Veículo fora da tabela também é gravado, sem planos, com o motivo. Se a tabela mudar, a cotação
velha não é corrigida: faz-se uma nova.

## 8. Os casos de conferência

O `dados.json` traz, em `casos_de_conferencia`, 10 cotações com a entrada e o resultado esperado ao
centavo (`regras` aponta as regras que cada caso exercita). Na análise, a gente roda também
**outros casos que você não viu**, pelas mesmas regras. Bater só os 10 não basta: as regras é que
precisam estar certas.

## 9. A entrega

Pela página do seu teste (o link que chegou no e-mail), até **quinta-feira, 17/12 às 19h**:

1. **o link do app publicado** (Vercel ou outro serviço; não vale localhost);
2. **o repositório no GitHub**, público;
3. **o manual de como cotar no seu sistema**: curto e direto, com imagens das telas (PDF, Google
   Docs, Notion ou um arquivo no repositório);
4. **os acessos**, se o app tiver login (um usuário de teste pra cada perfil);
5. **observações**: o que ficou de fora e as decisões que você tomou (opcional, mas conta).

Depois do prazo a entrega ainda é aceita, com observação.

### Antes de entregar, confira

- [ ] O app abre numa aba anônima, sem nada instalado.
- [ ] O login de teste que você mandou entra.
- [ ] O repositório é público e os commits têm o Claude ou o Codex como autor ou coautor.
- [ ] Nenhuma chave secreta no código (o `.env` fica fora do Git; a chave de serviço do Supabase
      nunca vai pro navegador).
- [ ] Sem login, ninguém vê nem muda a Configuração.
- [ ] As tabelas estão carregadas: dá pra cotar assim que abrir.
- [ ] Os 10 casos de conferência batem ao centavo.
- [ ] Dá pra ir do cliente até a proposta, sem travar, e a negociação aparece no funil.
- [ ] Todo botão faz alguma coisa.
- [ ] A proposta abre sem login e funciona no celular.
- [ ] O README explica como rodar o projeto.
- [ ] O manual de como cotar está no link enviado.
