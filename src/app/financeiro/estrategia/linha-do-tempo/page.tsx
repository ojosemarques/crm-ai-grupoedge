import { RoadmapPage, type RoadmapQuery } from "@/app/financeiro/estrategia/roadmap-page";

export const dynamic = "force-dynamic";

export default function Page({ searchParams }: Readonly<{ searchParams: Promise<RoadmapQuery> }>) {
  return <RoadmapPage searchParams={searchParams} view="linha-do-tempo" />;
}
