import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

const TODAS = ["version-update:semver-major", "version-update:semver-minor", "version-update:semver-patch"];

it("Dependabot não sobe sozinho um pacote com patch preso à versão exata", () => {
  const patches = readFileSync("pnpm-workspace.yaml", "utf8").split("patchedDependencies:")[1] ?? "";
  const pacotes = [...patches.matchAll(/^ {2}'?((?:@[^/']+\/)?[^@'\s]+)@/gmu)].map((achado) => achado[1] ?? "");
  const npm = readFileSync(".github/dependabot.yml", "utf8").split("- package-ecosystem: ").find((bloco) => bloco.startsWith("npm")) ?? "";
  const regras = [...npm.matchAll(/dependency-name: "?([^"\s]+)"?\n\s+update-types: \[(.*)\]/gu)]
    .map((achado) => ({ nome: achado[1] ?? "", tipos: achado[2] ?? "" }))
    .filter((regra) => TODAS.every((tipo) => regra.tipos.includes(`"${tipo}"`)));
  const coberto = (nome: string) => regras.some((regra) => (regra.nome.endsWith("*") ? nome.startsWith(regra.nome.slice(0, -1)) : regra.nome === nome));
  expect(pacotes).toContain("@prisma/client");
  expect(pacotes.filter((nome) => !coberto(nome))).toEqual([]);
});
