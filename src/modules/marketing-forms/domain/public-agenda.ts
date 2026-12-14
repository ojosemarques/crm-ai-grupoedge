import { addLocalDays, parseWorkspaceLocalDateTime, workspaceDateAt } from "@/shared/core/time/workspace-time";

export const PUBLIC_AGENDA_ZONE = "America/Sao_Paulo";
export const PUBLIC_AGENDA_MINUTES = 60;
export const PUBLIC_AGENDA_TITLE = "Reunião de diagnóstico";
export const PUBLIC_AGENDA_SELLERS = {
  "jhoncunha@politizai.com": 9,
  "ederafael@politizai.com": 11,
} as const;

// Recesso coletivo: sem expediente de 17/12/2026 até 03/01/2027 (volta em 04/01).
// A janela nunca atravessa o recesso: antes dele, oferece só os dias úteis até 16/12;
// durante ele, não oferece nenhum dia.
export const PUBLIC_AGENDA_CLOSURES = [{ from: "2026-12-17", to: "2027-01-03" }] as const;

export type AgendaSlot = { day: string; hour: number; startsAt: Date; endsAt: Date };
export type BusyInterval = { startsAt: Date; endsAt: Date };

export function publicAgendaWindow(now: Date) {
  const today = workspaceDateAt(now, PUBLIC_AGENDA_ZONE);
  const days: string[] = [];
  for (let day = today; days.length < 3; day = addLocalDays(day, 1)) {
    if (PUBLIC_AGENDA_CLOSURES.some(({ from, to }) => day >= from && day <= to)) break;
    const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
    if (weekday >= 1 && weekday <= 5) days.push(day);
  }
  const lastStartHour = Math.floor((19 * 60 - PUBLIC_AGENDA_MINUTES) / 60);
  const slots = days.flatMap((day) => Array.from({ length: lastStartHour - 9 + 1 }, (_, index): AgendaSlot => {
    const hour = index + 9;
    const startsAt = parseWorkspaceLocalDateTime(`${day}T${String(hour).padStart(2, "0")}:00`, PUBLIC_AGENDA_ZONE);
    return { day, hour, startsAt, endsAt: new Date(startsAt.getTime() + PUBLIC_AGENDA_MINUTES * 60_000) };
  })).filter(({ startsAt }) => startsAt > now);
  return { today, days, slots };
}

export function isSellerAvailable(slot: AgendaSlot, opensAt: number, intervals: readonly BusyInterval[]) {
  return slot.hour >= opensAt && !intervals.some(({ startsAt, endsAt }) => startsAt < slot.endsAt && endsAt > slot.startsAt);
}
