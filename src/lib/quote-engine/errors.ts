import type { QuoteError, QuoteErrorCode } from "./types.ts";

const messages: Record<QuoteErrorCode, string> = {
  entrada_invalida: "Os dados informados para a cotação são inválidos.",
  uf_sem_regional: "O estado informado não pertence a uma regional.",
  uf_obrigatoria: "Escolha o estado de circulação.",
  regional_fora_da_base: "A base selecionada não atende esta regional.",
  base_inexistente: "A base informada não existe.",
  sem_tabela_vigente: "Não há tabela vigente para esta regional e data.",
  sem_plano_na_faixa: "Não há plano disponível para esta faixa.",
  plano_indisponivel: "O plano escolhido não está disponível para esta cotação.",
  adicionais_conflitantes: "Os adicionais selecionados são conflitantes.",
};

export function quoteError(codigo: QuoteErrorCode): QuoteError {
  return { status: "erro", codigo, mensagem: messages[codigo] };
}
