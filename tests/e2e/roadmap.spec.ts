import { expect, test, type Page } from "@playwright/test";

import { enterDemoCompany } from "./helpers/company-hub";
import { DEMO_SEED_PASSWORD, DEMO_USERS } from "@/modules/settings/application/demo-seed-service";

async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(DEMO_SEED_PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click();
  await enterDemoCompany(page);
  await expect(page).toHaveURL(/\/$/);
}

const drawer = (page: Page) => page.getByRole("dialog");

test("administrador navega pelo roadmap, move T03, faz check-in em T17, lança leitura de K09 e revisa M1", async ({ page }) => {
  await login(page, DEMO_USERS[0].email);
  await page.goto("/financeiro");
  await page.locator(`a[href="/financeiro/estrategia"]:visible`).first().click();
  await expect(page).toHaveURL(/\/financeiro\/estrategia$/);
  await expect(page.getByRole("heading", { name: "Roadmap Politizai 2027", exact: false }).first()).toBeVisible();
  await expect(page.getByText("Rascunho · v1")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Foco da semana" })).toBeVisible();
  await expect(page.getByRole("heading", { name: /Próximo marco/ })).toBeVisible();

  // Iniciativas: arrastar T03 de Agora para Próximo (confirma a saída do Agora).
  await page.getByRole("navigation", { name: "Visões do roadmap" }).getByRole("link", { name: "Iniciativas" }).click();
  await expect(page).toHaveURL(/\/financeiro\/estrategia\/iniciativas/);
  const card = page.getByTestId("card-T03");
  await expect(card).toBeVisible();
  const lane = card.locator("xpath=..");
  const target = lane.locator("xpath=following-sibling::div[1]");
  page.once("dialog", (dialog) => void dialog.accept());
  const transfer = await page.evaluateHandle(() => new DataTransfer());
  await card.dispatchEvent("dragstart", { dataTransfer: transfer });
  await target.dispatchEvent("dragover", { dataTransfer: transfer });
  await target.dispatchEvent("drop", { dataTransfer: transfer });
  await expect(page.getByText("T03 movida para Próximo.")).toBeVisible();

  // Drawer por URL e check-in.
  await page.goto("/financeiro/estrategia/iniciativas?item=T17");
  await expect(drawer(page).getByRole("heading", { name: /prefeituras/ })).toBeVisible();
  await drawer(page).getByRole("button", { name: "Check-in" }).click();
  await page.getByLabel("O que aconteceu desde o último check-in?").fill("Duas prefeituras em negociação (E2E).");
  await page.getByRole("button", { name: "Registrar check-in" }).click();
  await expect(page.getByText("Check-in de T17 registrado.")).toBeVisible();
  await expect(drawer(page).getByText("Duas prefeituras em negociação (E2E).").first()).toBeVisible();
  await drawer(page).getByRole("button", { name: "Fechar" }).click();

  // Metas e marcos: leitura de K09 e revisão de M1.
  await page.getByRole("navigation", { name: "Visões do roadmap" }).getByRole("link", { name: "Metas e marcos" }).click();
  await page.goto("/financeiro/estrategia/metas?item=K09");
  await drawer(page).getByRole("button", { name: "Lançar leitura" }).click();
  await page.getByLabel(/^Valor/).fill("2");
  await page.getByRole("button", { name: "Lançar leitura" }).last().click();
  await expect(page.getByText("Leitura de K09 lançada.")).toBeVisible();
  await drawer(page).getByRole("button", { name: "Fechar" }).click();

  await page.goto("/financeiro/estrategia/metas?item=M1");
  await drawer(page).getByRole("button", { name: "Revisar marco" }).click();
  await page.getByLabel("Nota da revisão").fill("Revisão E2E do marco.");
  await page.getByRole("button", { name: "Salvar revisão" }).click();
  await expect(page.getByText("Marco M1 revisado.")).toBeVisible();
  await expect(drawer(page).getByText("Revisou").first()).toBeVisible();

  // As outras visões abrem.
  for (const name of ["Linha do tempo", "Decisões e riscos"]) {
    await page.goto("/financeiro/estrategia");
    await page.getByRole("navigation", { name: "Visões do roadmap" }).getByRole("link", { name }).click();
    await expect(page.getByRole("link", { name, exact: true })).toHaveAttribute("aria-current", "page");
  }
  await expect(page.getByRole("heading", { name: "Matriz de riscos" })).toBeVisible();
});

test("SDR lê o roadmap sem botões de edição", async ({ page }) => {
  await login(page, DEMO_USERS[2].email);
  await page.goto("/financeiro/estrategia?item=T17");
  await expect(drawer(page).getByRole("heading", { name: /prefeituras/ })).toBeVisible();
  await expect(drawer(page).getByRole("button", { name: "Check-in" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Aprovar" })).toHaveCount(0);
});
