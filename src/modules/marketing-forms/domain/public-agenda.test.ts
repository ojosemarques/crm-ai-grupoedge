import { describe, expect, it } from "vitest";
import { isSellerAvailable, publicAgendaWindow, PUBLIC_AGENDA_SELLERS } from "./public-agenda";

describe("agenda pública", () => {
  it("abre no dia de Brasília, vira o mês e omite horários passados", () => {
    const { today, days, slots } = publicAgendaWindow(new Date("2026-11-01T00:15:00Z"));
    expect(today).toBe("2026-10-31");
    expect(days).toEqual(["2026-11-02", "2026-11-03", "2026-11-04"]);
    expect(slots[0]?.startsAt.toISOString()).toBe("2026-11-02T12:00:00.000Z");
    expect(slots.at(-1)?.endsAt.toISOString()).toBe("2026-11-04T22:00:00.000Z");
    expect(slots.filter((slot) => slot.day === "2026-11-02").map((slot) => slot.hour))
      .toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18]);
  });

  it("respeita a abertura de cada vendedor e sobreposições na hora inteira", () => {
    const { slots } = publicAgendaWindow(new Date("2026-11-09T11:00:00Z"));
    const [nine, ten, eleven] = slots;
    expect(isSellerAvailable(nine!, PUBLIC_AGENDA_SELLERS["jhoncunha@politizai.com"], [])).toBe(true);
    expect(isSellerAvailable(ten!, PUBLIC_AGENDA_SELLERS["ederafael@politizai.com"], [])).toBe(false);
    expect(isSellerAvailable(eleven!, PUBLIC_AGENDA_SELLERS["ederafael@politizai.com"], [
      { startsAt: new Date("2026-11-09T14:45:00Z"), endsAt: new Date("2026-11-09T14:55:00Z") },
    ])).toBe(false);
    expect(isSellerAvailable(eleven!, 11, [
      { startsAt: new Date("2026-11-09T13:00:00Z"), endsAt: new Date("2026-11-09T14:00:00Z") },
      { startsAt: new Date("2026-11-09T15:00:00Z"), endsAt: new Date("2026-11-09T15:30:00Z") },
    ])).toBe(true);
  });

  it("pula sábado e domingo na janela que começa na sexta", () => {
    const { days, slots } = publicAgendaWindow(new Date("2026-11-13T11:00:00Z"));
    expect(days).toEqual(["2026-11-13", "2026-11-16", "2026-11-17"]);
    expect([...new Set(slots.map(({ day }) => day))]).toEqual(days);
  });

  it("não oferece um horário que já começou", () => {
    expect(publicAgendaWindow(new Date("2026-11-09T12:00:00Z")).slots[0]?.hour).toBe(10);
  });

  it("não atravessa o recesso de fim de ano e reabre em 04/01", () => {
    expect(publicAgendaWindow(new Date("2026-12-14T11:00:00Z")).days).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
    expect(publicAgendaWindow(new Date("2026-12-15T11:00:00Z")).days).toEqual(["2026-12-15", "2026-12-16"]);
    expect(publicAgendaWindow(new Date("2026-12-16T11:00:00Z")).days).toEqual(["2026-12-16"]);
    const closed = publicAgendaWindow(new Date("2026-12-22T11:00:00Z"));
    expect(closed.days).toEqual([]);
    expect(closed.slots).toEqual([]);
    expect(publicAgendaWindow(new Date("2027-01-04T11:00:00Z")).days).toEqual(["2027-01-04", "2027-01-05", "2027-01-06"]);
  });
});
