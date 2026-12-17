export type VehicleType = "carro" | "moto" | "caminhao";

export interface Region {
  id: string;
  nome: string;
  ufs: string[];
}

export interface SalesBase {
  id: string;
  nome: string;
  publico: "externo" | "interno";
  regionais: string[];
}

export interface VehicleCategory {
  id: string;
  nome: string;
  tipo_veiculo: VehicleType;
  desempate: number;
}

export interface ServiceDefinition {
  id: string;
  nome: string;
  tipo: "assistencia" | "beneficio";
}

export interface AdditionalDefinition {
  id: string;
  nome: string;
  preco_centavos: number;
  conflita_com: string[];
}

export interface PlanService {
  servico: string;
  detalhe?: string;
}

export interface PlanAdditional {
  adicional: string;
  preco_centavos: number;
}

export interface PlanComposition {
  servicos: PlanService[];
  adicionais: PlanAdditional[];
}

export interface Plan {
  id: string;
  nome: string;
  descricao: string;
  tipo_veiculo: VehicleType;
  ordem: number;
  regionais: string[];
  composicao: Record<string, PlanComposition>;
}

export type Participation =
  | { tipo: "fixa"; centavos: number }
  | { tipo: "percentual"; bps: number };

export interface PriceBand {
  categoria: string;
  fipe_de_centavos: number;
  fipe_ate_centavos: number;
  adesao_centavos: number | null;
  participacao: Participation;
  cobra_rastreador: boolean;
  mensalidades: Record<string, number>;
}

export interface PriceTable {
  id: string;
  regional: string;
  nome: string;
  vigente_de: string;
  vigente_ate: string | null;
  adesao_padrao_centavos: number;
  lista_de_veiculos: string;
  teto_centavos: Record<string, number>;
  faixas: PriceBand[];
}

export interface VehicleBrandRecord {
  marca: string;
  ano_minimo: number | null;
  familias: string[];
  versoes: string[];
}

export type VehicleList = Record<string, VehicleBrandRecord[]>;

export interface QuoteDataset {
  versao: string;
  moeda: string;
  notas: string[];
  regionais: Region[];
  bases: SalesBase[];
  categorias: VehicleCategory[];
  servicos: ServiceDefinition[];
  adicionais: AdditionalDefinition[];
  planos: Plan[];
  tabelas: PriceTable[];
  listas_de_veiculos: Record<string, VehicleList>;
}

export interface QuoteInput {
  data: string;
  base: string;
  uf?: string;
  tipo: VehicleType;
  marca: string;
  modelo: string;
  ano_modelo?: number;
  valor_fipe_centavos: number;
  plano?: string;
  adicionais?: Record<string, string[]>;
  adesoes?: Record<string, number>;
  cupom_pct?: number;
}

export type QuoteErrorCode =
  | "entrada_invalida"
  | "uf_sem_regional"
  | "uf_obrigatoria"
  | "regional_fora_da_base"
  | "base_inexistente"
  | "sem_tabela_vigente"
  | "sem_plano_na_faixa"
  | "plano_indisponivel"
  | "adicionais_conflitantes";

export interface QuoteError {
  status: "erro";
  codigo: QuoteErrorCode;
  mensagem: string;
}

export type OutsideReason =
  | "nao_coberto"
  | "ano_nao_coberto"
  | "sem_faixa"
  | "acima_do_teto";

export interface OutsideQuote {
  status: "fora_da_tabela";
  regional: string;
  tabela: string;
  categoria: string | null;
  motivo: OutsideReason;
  teto_centavos: number | null;
  cobre_desde: number | null;
}

export interface QuotedAdditional {
  adicional: string;
  nome: string;
  preco_centavos: number;
  marcado: boolean;
}

export interface QuotedService {
  servico: string;
  nome: string;
  detalhe?: string;
  texto: string;
}

export interface QuotedPlan {
  plano: string;
  nome: string;
  selecionado: boolean;
  servicos: QuotedService[];
  adicionais: QuotedAdditional[];
  mensalidade_original_centavos: number;
  adicionais_centavos: number;
  cupom_pct: number;
  mensalidade_final_centavos: number;
  adesao_original_centavos: number;
  adesao_final_centavos: number;
}

export interface SuccessfulQuote {
  status: "ok";
  regional: string;
  tabela: string;
  categoria: string;
  faixa: [number, number];
  participacao: {
    tipo: "fixa" | "percentual";
    bps: number | null;
    valor_centavos: number;
  };
  cobra_rastreador: boolean;
  adesao_original_centavos: number;
  adesao_final_centavos: number;
  planos: QuotedPlan[];
  valida_ate: string;
}

export type QuoteResult = QuoteError | OutsideQuote | SuccessfulQuote;
