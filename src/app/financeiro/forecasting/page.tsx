import { GrowthPlanPage, type GrowthPlanQuery } from "@/app/financeiro/growth-plan-page";

export const dynamic = "force-dynamic";

export default function Page({ searchParams }: Readonly<{ searchParams: Promise<GrowthPlanQuery> }>) {
  return <GrowthPlanPage view="forecasting" searchParams={searchParams} />;
}
