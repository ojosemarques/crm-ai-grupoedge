"use client";

import { useState, type FormEvent } from "react";

import styles from "../../public.module.css";

type Question = { id: string; label: string; type: "TEXT" | "TEXTAREA" | "SELECT" | "DATE"; required: boolean; options?: string[] | undefined; help?: string | null | undefined };

export function OnboardingForm({ token, questions, alreadySubmitted }: Readonly<{ token: string; questions: Question[]; alreadySubmitted: boolean }>) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done">("idle");
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      const response = await fetch(`/api/public/relationship/form/${encodeURIComponent(token)}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ answers, ...(website ? { website } : {}) }) });
      if (!response.ok) {
        const body = await response.json().catch(() => null) as { error?: { message?: string } } | null;
        setError(body?.error?.message ?? "Não foi possível enviar. Tente de novo em instantes.");
        setState("idle");
        return;
      }
      setState("done");
    } catch {
      setError("Sem conexão. Confira a internet e tente de novo.");
      setState("idle");
    }
  }

  if (state === "done") return <div className={styles.success} role="status">Recebemos as suas respostas. Obrigado! Agora é só combinarmos a data da integração no grupo do WhatsApp.</div>;

  return <form onSubmit={submit} style={{ display: "grid", gap: 18 }}>
    {alreadySubmitted ? <div className={styles.success}>Você já respondeu este formulário. Se quiser, pode enviar de novo com respostas atualizadas.</div> : null}
    {questions.map((question) => {
      const id = `q-${question.id}`;
      const value = answers[question.id] ?? "";
      const set = (next: string) => setAnswers((current) => ({ ...current, [question.id]: next }));
      return <label key={question.id} className={styles.field} htmlFor={id}>
        <span>{question.label}{question.required ? <span className={styles.required} aria-hidden="true">*</span> : null}</span>
        {question.help ? <small>{question.help}</small> : null}
        {question.type === "TEXTAREA" ? <textarea id={id} className={styles.input} value={value} required={question.required} maxLength={5000} onChange={(event) => set(event.target.value)} />
          : question.type === "SELECT" ? <select id={id} className={styles.input} value={value} required={question.required} onChange={(event) => set(event.target.value)}><option value="">Escolha…</option>{(question.options ?? []).map((option) => <option key={option} value={option}>{option}</option>)}</select>
          : <input id={id} className={styles.input} type={question.type === "DATE" ? "date" : "text"} value={value} required={question.required} maxLength={5000} onChange={(event) => set(event.target.value)} />}
      </label>;
    })}
    <label className={styles.trap} aria-hidden="true">Site<input tabIndex={-1} autoComplete="off" value={website} onChange={(event) => setWebsite(event.target.value)} /></label>
    {error ? <div className={styles.error} role="alert">{error}</div> : null}
    <button type="submit" className={styles.button} disabled={state === "sending"}>{state === "sending" ? "Enviando…" : "Enviar respostas"}</button>
  </form>;
}
