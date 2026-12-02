import { z } from "zod";

export function isMetaNativeTestLead(fields: Record<string, unknown>, phoneKey?: string) {
  return ["phone_number", "phone", ...(phoneKey ? [phoneKey] : [])].some((key) => typeof fields[key] === "string" && /^<test lead: dummy data for [^<>]+>$/.test(fields[key]));
}

export const metaNativeResponseSchema = z.object({
  formName: z.string().min(1).max(200),
  answers: z.array(z.object({ questionKey: z.string().min(1).max(300), question: z.string().min(1).max(500), displayValue: z.string().max(2000) }).strict()).max(100),
}).strict();

export function metaNativeAnswers(form: { name?: unknown; questions?: unknown }, fields: Record<string, unknown>, fallbackName: string) {
  const questions = Array.isArray(form.questions) ? form.questions.slice(0, 100) as { key?: unknown; label?: unknown; type?: unknown }[] : [];
  return {
    formName: String(form.name || fallbackName).slice(0, 200),
    answers: questions.flatMap((question) => {
      const key = String(question.key ?? "");
      if (question.type !== "CUSTOM" || !key || key.length > 300 || /password|secret|token|authorization|cookie/i.test(key)) return [];
      const value = fields[key];
      if (value === undefined || value === null || !["string", "number", "boolean"].includes(typeof value)) return [];
      return [{ questionKey: key, question: String(question.label || key).slice(0, 500), displayValue: String(value).slice(0, 2000) }];
    }),
  };
}

// Meta returns multiple-choice answers as option keys ("de_r$_300_a_r$_500").
// Free-text answers keep their spaces and are shown as typed.
export function readableMetaNativeValue(value: string) {
  if (!value.includes("_") || /\s/.test(value)) return value;
  const text = value.replace(/_+/g, " ").replace(/\br\$/gi, "R$").trim();
  return text.charAt(0).toLocaleUpperCase("pt-BR") + text.slice(1);
}
