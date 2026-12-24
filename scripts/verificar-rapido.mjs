#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

const LIMITE_MS = 170_000;
const git = (...args) => {
  const saida = spawnSync("git", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (saida.status !== 0) throw new Error(`git ${args[0]}: ${saida.stderr.trim()}`);
  return saida.stdout.split("\0").filter(Boolean);
};

const base = spawnSync("git", ["merge-base", "HEAD", "origin/main"], { encoding: "utf8" }).stdout.trim() || "HEAD";
const alterados = [...new Set([
  ...git("diff", "-z", "--no-renames", "--name-only", base),
  ...git("ls-files", "-z", "--others", "--exclude-standard"),
])];
const codigo = alterados.filter((arquivo) => /\.(?:[cm]?[jt]sx?)$/u.test(arquivo));
const vivos = codigo.filter((arquivo) => existsSync(arquivo));
const banco = alterados.some((arquivo) => arquivo.startsWith("prisma/"));
const passos = [["segredos e artefatos", "pnpm", ["security:scan"]]];

if (codigo.length || banco || alterados.some((arquivo) => /^(?:package|tsconfig)[^/]*\.json$/u.test(arquivo))) passos.push(["tipos", "pnpm", ["typecheck"]]);
if (vivos.length) {
  passos.push(["lint", "node_modules/.bin/eslint", ["--no-warn-ignored", ...vivos]]);
  const fonte = vivos.filter((arquivo) => arquivo.startsWith("src/"));
  if (fonte.length) passos.push(["testes ligados à mudança", "node_modules/.bin/vitest", ["related", "--run", "--passWithNoTests", "--reporter=dot", "--maxWorkers=3", ...fonte]]);
}

console.log(`Verificação rápida: ${alterados.length} arquivo(s) alterado(s), ${passos.length} checagens.`);
const resultados = await Promise.all(passos.map(([nome, comando, args]) => new Promise((resolver) => {
  const inicio = Date.now();
  let saida = "";
  let estourou = false;
  const filho = spawn(comando, args, { detached: true, env: { DATABASE_URL: "postgresql://build:build@127.0.0.1:5432/build", ...process.env, NO_COLOR: "1" } });
  const prazo = setTimeout(() => {
    estourou = true;
    try { process.kill(-filho.pid, "SIGKILL"); } catch { filho.kill("SIGKILL"); }
  }, LIMITE_MS);
  const guardar = (parte) => { saida = (saida + parte).slice(-100_000); };
  filho.stdout.on("data", guardar);
  filho.stderr.on("data", guardar);
  filho.on("error", (erro) => guardar(erro.message));
  filho.on("close", (status) => {
    clearTimeout(prazo);
    const estado = estourou ? "incompleto" : status === 0 ? "ok" : "FALHOU";
    console.log(`${estado.padEnd(10)} ${nome} (${Math.round((Date.now() - inicio) / 1000)}s)`);
    resolver({ nome, estado, saida });
  });
})));

for (const { nome, saida } of resultados.filter(({ estado }) => estado === "FALHOU")) console.log(`\n--- ${nome}\n${saida.trim().split("\n").slice(-40).join("\n")}`);
if (banco) console.log("\nMudou prisma/: confira também com pnpm test:integration num banco local; o CI aplica as migrations do zero.");
process.exit(resultados.some(({ estado }) => estado === "FALHOU") ? 1 : resultados.some(({ estado }) => estado === "incompleto") ? 2 : 0);
