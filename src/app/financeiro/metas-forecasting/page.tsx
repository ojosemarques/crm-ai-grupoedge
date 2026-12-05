import FinancePage from "@/app/financeiro/page";

export const dynamic = "force-dynamic";

type Query = Readonly<{ month?: string; year?: string; view?: string; plan?: string; version?: string }>;

/** Rota própria de Financeiro › Metas e Forecasting, para o item do menu lateral. */
export default async function GrowthPlanPage({ searchParams }: Readonly<{ searchParams: Promise<Query> }>) {
  const query = await searchParams;
  return FinancePage({ searchParams: Promise.resolve({ ...query, section: "metas-forecasting" }) });
}
