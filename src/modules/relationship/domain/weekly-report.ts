// Relatório de sexta: texto pronto para o grupo de WhatsApp, montado só com dados que existem.
// Regra: nenhum número inventado. Sem dado, o bloco diz "sem dado nesta semana".

export const valueMetricKeys = ["aiActions", "citizenMessages", "demandsCreated", "demandsResolved", "agendaEvents", "contents", "supporters"] as const;
export type ValueMetricKey = (typeof valueMetricKeys)[number];
export type ValueMetrics = Partial<Record<ValueMetricKey, number>>;

export const valueMetricLabels: Readonly<Record<ValueMetricKey, string>> = {
  aiActions: "ações feitas pelos agentes de IA",
  citizenMessages: "mensagens de WhatsApp tratadas pela plataforma",
  demandsCreated: "demandas registradas",
  demandsResolved: "demandas resolvidas",
  agendaEvents: "compromissos organizados na agenda",
  contents: "conteúdos e posicionamentos gerados",
  supporters: "apoiadores cadastrados",
};

export type WeeklyReportData = Readonly<{
  clientName: string;
  weekStart: string;
  weekEnd: string;
  usageKnown: boolean;
  metrics: ValueMetrics;
  activePeople: number | null;
  totalPeople: number | null;
  teamDone: readonly string[];
  demandsResolved: readonly string[];
  cumulative: ValueMetrics;
  cumulativeSince: string | null;
  minutesSavedPerAiAction: number;
  nextSteps: readonly string[];
  clientPending: readonly string[];
  highlight: string | null;
  ownerName: string;
}>;

const number = (value: number) => new Intl.NumberFormat("pt-BR").format(value);
const day = (localDate: string) => `${localDate.slice(8, 10)}/${localDate.slice(5, 7)}`;

/** Sugestão de destaque: o maior número da semana. */
export function suggestHighlight(metrics: ValueMetrics): string | null {
  const best = valueMetricKeys.map((key) => [key, metrics[key] ?? 0] as const).filter(([, value]) => value > 0).sort((left, right) => right[1] - left[1])[0];
  return best ? `${number(best[1])} ${valueMetricLabels[best[0]]} nesta semana` : null;
}

export function sumMetrics(...sets: readonly ValueMetrics[]): ValueMetrics {
  const result: ValueMetrics = {};
  for (const set of sets) for (const key of valueMetricKeys) if (typeof set[key] === "number") result[key] = (result[key] ?? 0) + (set[key] ?? 0);
  return result;
}

export function hoursSaved(metrics: ValueMetrics, minutesPerAction: number): number {
  return Math.round(((metrics.aiActions ?? 0) * minutesPerAction) / 60);
}

export function buildWeeklyReportText(data: WeeklyReportData): string {
  const lines: string[] = [];
  lines.push(`*Relatório da semana · ${data.clientName}*`);
  lines.push(`${day(data.weekStart)} a ${day(data.weekEnd)}`);
  lines.push("");
  if (data.highlight) {
    lines.push(`⭐ *Destaque:* ${data.highlight}`);
    lines.push("");
  }
  lines.push("*📊 Números da semana*");
  const metricLines = valueMetricKeys.filter((key) => (data.metrics[key] ?? 0) > 0).map((key) => `• ${number(data.metrics[key]!)} ${valueMetricLabels[key]}`);
  if (!data.usageKnown || metricLines.length === 0) lines.push("• Sem dado de uso nesta semana");
  else lines.push(...metricLines);
  if (data.usageKnown && data.activePeople !== null) lines.push(`• ${number(data.activePeople)} ${data.activePeople === 1 ? "pessoa da equipe usou" : "pessoas da equipe usaram"} a plataforma`);
  lines.push("");
  lines.push("*🛠️ O que o nosso time fez*");
  const done = [...data.demandsResolved.map((title) => `Demanda resolvida: ${title}`), ...data.teamDone];
  if (done.length === 0) lines.push("• Acompanhamento da operação e suporte à equipe");
  else lines.push(...done.slice(0, 12).map((title) => `• ${title}`));
  const cumulativeLines = valueMetricKeys.filter((key) => (data.cumulative[key] ?? 0) > 0).map((key) => `• ${number(data.cumulative[key]!)} ${valueMetricLabels[key]}`);
  if (cumulativeLines.length) {
    lines.push("");
    lines.push(`*📈 Desde o início${data.cumulativeSince ? ` (${day(data.cumulativeSince)})` : ""}*`);
    lines.push(...cumulativeLines);
    const hours = hoursSaved(data.cumulative, data.minutesSavedPerAiAction);
    if (hours > 0 && data.minutesSavedPerAiAction > 0) lines.push(`• Cerca de ${number(hours)} horas de trabalho economizadas (${data.minutesSavedPerAiAction} min por ação da IA)`);
  }
  const next = [...data.nextSteps, ...data.clientPending.map((title) => `Com vocês: ${title}`)];
  if (next.length) {
    lines.push("");
    lines.push("*➡️ Próximos passos*");
    lines.push(...next.slice(0, 8).map((title) => `• ${title}`));
  }
  lines.push("");
  lines.push(`Qualquer dúvida, é só chamar aqui. ${data.ownerName}`);
  return lines.join("\n");
}
