import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const sourceRoot = path.resolve(import.meta.dirname, "../../..");

function sourceFiles(directory: string): string[] {
  return readdirSync(directory).flatMap((entry) => {
    const fullPath = path.join(directory, entry);
    if (statSync(fullPath).isDirectory()) return entry === "generated" ? [] : sourceFiles(fullPath);
    return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [fullPath] : [];
  });
}

describe("compatibilidade de fetch com Cloudflare Workers", () => {
  // Workers throws a TypeError for redirect: "error" before sending the request,
  // which silently broke Telegram alerts, e-mail, WhatsApp and Meta integrations.
  it("não usa redirect: \"error\"", () => {
    const offenders = sourceFiles(sourceRoot).filter((file) => readFileSync(file, "utf8").split("\n")
      .some((line) => !line.trimStart().startsWith("//") && /redirect:\s*["']error["']/.test(line)));
    expect(offenders.map((file) => path.relative(sourceRoot, file))).toEqual([]);
  });
});
