import { enterDemoCompany } from "./helpers/company-hub";
import { expect, test, type Page } from "@playwright/test";

import {
  DEMO_SEED_PASSWORD,
  DEMO_USERS,
} from "@/modules/settings/application/demo-seed-service";

async function login(page: Page) {
  await page.goto("/login");
  await page.getByLabel("E-mail").fill(DEMO_USERS[0]!.email);
  await page.getByLabel("Senha").fill(DEMO_SEED_PASSWORD);
  await page.getByRole("button", { name: "Entrar" }).click(); await enterDemoCompany(page);
  await expect(page).toHaveURL(/\/$/);
}

async function expectNoHorizontalOverflow(page: Page, route: string) {
  const dimensions = await page.evaluate(() => ({
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }));
  expect(dimensions.scrollWidth, `overflow horizontal em ${route}`).toBeLessThanOrEqual(dimensions.clientWidth);
}

test("o pós-venda vive em Relacionamento Clientes e as telas antigas redirecionam", async ({ page }) => {
  await login(page);
  await page.goto("/relacionamento");
  await expect(page.getByRole("heading", { name: "Relacionamento Clientes", level: 1 })).toBeVisible();
  for (const route of ["/onboarding", "/customer-success", "/customer-service", "/farmer"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/relacionamento/);
  }
});

test("Relacionamento Clientes é utilizável em viewport móvel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.goto("/relacionamento", { waitUntil: "domcontentloaded" });
  await expect(page.getByRole("heading", { name: "Relacionamento Clientes", level: 1 })).toBeVisible();
  await expect(page).not.toHaveURL(/\/(login|acesso-negado)/);
  await expectNoHorizontalOverflow(page, "/relacionamento");
});

test("protege as APIs pós-venda sem sessão", async ({ request }) => {
  for (const route of ["/api/onboarding", "/api/customer-success", "/api/farmer", "/api/relationship"]) {
    const response = await request.get(route);
    const body = await response.json();
    expect(response.status(), route).toBe(401);
    expect(body.error).toMatchObject({ code: "AUTHENTICATION_REQUIRED" });
  }
});
