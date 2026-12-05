import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** Endereço antigo: Metas e Forecasting agora são telas separadas. */
export default async function LegacyGrowthPlanPage({ searchParams }: Readonly<{ searchParams: Promise<Record<string, string | undefined>> }>) {
  const { view, ...rest } = await searchParams;
  const query = new URLSearchParams(Object.entries(rest).filter((entry): entry is [string, string] => typeof entry[1] === "string")).toString();
  redirect(`/financeiro/${view === "forecasting" ? "forecasting" : "metas"}${query ? `?${query}` : ""}`);
}
