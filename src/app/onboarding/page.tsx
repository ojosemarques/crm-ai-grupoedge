import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Substituída por Clientes › Relacionamento Clientes (canal único de pós-venda). */
export default function LegacyPostSalesPage() {
  redirect("/relacionamento");
}
