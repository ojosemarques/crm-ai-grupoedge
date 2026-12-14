import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { getRelationshipService } from "@/modules/relationship/application/relationship-service";

import styles from "../../public.module.css";
import { OnboardingForm } from "./onboarding-form";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { follow: false, index: false }, title: "Formulário de onboarding" };

/** Formulário de onboarding que o cliente responde por link (sem login). */
export default async function OnboardingFormPage({ params }: Readonly<{ params: Promise<{ token: string }> }>) {
  const { token } = await params;
  const form = await getRelationshipService().publicForm(token);
  if (!form) notFound();
  return <main className={styles.page}>
    <div className={styles.card}>
      <p className={styles.brand}>Politizai · {form.clientName}</p>
      <h1>{form.title}</h1>
      {form.intro ? <p className={styles.intro}>{form.intro}</p> : null}
      <OnboardingForm token={token} questions={form.questions.map((question) => ({ ...question, options: question.options ? [...question.options] : undefined }))} alreadySubmitted={Boolean(form.submittedAt)} />
    </div>
  </main>;
}
