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

test("administrador cria, publica e acompanha o plano em Metas e Forecasting", async ({ page }) => {
  await login(page, DEMO_USERS[0].email);
  await page.goto("/financeiro");
  await expect(page.locator(`a[href="/financeiro/metas-forecasting"]:visible`).first()).toBeVisible();
  await page.goto("/financeiro?section=metricas-metas");
  const tabs = page.getByRole("navigation", { name: "Seções do financeiro" });
  await expect(tabs.getByRole("link", { name: "Métricas Metas" })).toBeVisible();
  await tabs.getByRole("link", { name: "Metas e Forecasting" }).click();
  await expect(page).toHaveURL(/\/financeiro\/metas-forecasting/);
  const panel = page.getByTestId("growth-plan-panel");
  await expect(panel).toBeVisible();

  if (await panel.getByRole("button", { name: "Criar rascunho" }).isVisible()) {
    await panel.getByLabel("Chave").fill("plano-e2e");
    await panel.getByLabel("Nome").fill("Plano E2E");
    await panel.getByLabel("Primeiro mês").fill("2027-01");
    await panel.getByRole("button", { name: "Criar rascunho" }).click();
    await expect(page.getByTestId("growth-plan-title")).toContainText("Rascunho");
    page.once("dialog", (dialog) => void dialog.accept("Plano aprovado no teste E2E."));
    await page.getByRole("button", { name: "Publicar" }).click();
  }
  await expect(page.getByTestId("growth-plan-title")).toContainText("Publicado");
  await expect(page.getByTestId("growth-plan-cards")).toBeVisible();
  await expect(page.getByTestId("growth-plan-funnel")).toBeVisible();
  await expect(page.getByTestId("growth-plan-semester")).toContainText("Contratos novos");

  await page.getByRole("navigation", { name: "Metas e Forecasting" }).getByRole("link", { name: "Forecasting" }).click();
  await expect(page.getByTestId("growth-plan-verdict")).toContainText(/Dentro do plano|Atenção|Fora do plano|Sem base/);
  await expect(page.getByTestId("growth-plan-forecast-table")).toContainText("Projeção");
  await page.getByRole("button", { name: "Congelar forecast de hoje" }).click();
  await expect(page.getByText("Forecast de hoje congelado.")).toBeVisible();
});

test("SDR não vê a aba Metas e Forecasting", async ({ page }) => {
  await login(page, DEMO_USERS[2].email);
  const response = await page.goto("/financeiro/metas-forecasting");
  expect(response?.status() ?? 200).toBeLessThan(500);
  await expect(page).toHaveURL(/acesso-negado|login|\/$/);
  await expect(page.getByTestId("growth-plan-panel")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Metas e Forecasting" })).toHaveCount(0);
  await page.goto("/");
  await expect(page.getByRole("link", { name: "Metas e Forecasting" })).toHaveCount(0);
});
