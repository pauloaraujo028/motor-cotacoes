"use client";

import { Button } from "@/components/ui/button";

export function ProposalPrintButton() {
  return <Button className="print:hidden" variant="secondary" onClick={() => window.print()}>Imprimir ou salvar em PDF</Button>;
}
