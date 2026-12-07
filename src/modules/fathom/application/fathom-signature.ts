import { createHmac, timingSafeEqual } from "node:crypto";

import { ApplicationError } from "@/shared/core/errors/application-error";

function fail(message: string, code: string, statusCode: number): never {
  throw new ApplicationError(message, { code, statusCode, expose: true });
}

function decodeSecret(secret: string): Buffer {
  const encoded = secret.startsWith("whsec_") ? secret.slice(6) : secret;
  const decoded = Buffer.from(encoded, "base64");
  if (decoded.length < 16) fail("O webhook do Fathom não está configurado.", "FATHOM_WEBHOOK_CONFIGURATION_INVALID", 503);
  return decoded;
}

function matchesAny(expected: string, header: string): boolean {
  const left = Buffer.from(expected);
  return header.split(/\s+/).some((entry) => {
    const supplied = entry.includes(",") ? entry.slice(entry.indexOf(",") + 1) : entry;
    const right = Buffer.from(supplied);
    return left.length === right.length && timingSafeEqual(left, right);
  });
}

export type FathomWebhookHeaders = Readonly<{ id: string | null; timestamp: string | null; signature: string | null }>;

/** Assinatura no padrão Standard Webhooks usado pelo Fathom: HMAC-SHA256 de `id.timestamp.corpo`. */
export function verifyFathomWebhook(secret: string | null, headers: FathomWebhookHeaders, rawBody: string, now: Date = new Date()): void {
  if (!secret) fail("O webhook do Fathom não está configurado.", "FATHOM_WEBHOOK_CONFIGURATION_INVALID", 503);
  if (!headers.id || !headers.timestamp || !headers.signature) fail("Cabeçalhos do webhook ausentes.", "FATHOM_WEBHOOK_HEADERS_MISSING", 401);
  if (!/^\d{10,13}$/.test(headers.timestamp)) fail("Timestamp do webhook inválido.", "FATHOM_WEBHOOK_TIMESTAMP_INVALID", 401);
  const timestampMs = headers.timestamp.length === 13 ? Number(headers.timestamp) : Number(headers.timestamp) * 1_000;
  if (Math.abs(now.getTime() - timestampMs) > 5 * 60_000) fail("Webhook fora da janela temporal.", "FATHOM_WEBHOOK_EXPIRED", 401);
  const expected = createHmac("sha256", decodeSecret(secret)).update(`${headers.id}.${headers.timestamp}.${rawBody}`).digest("base64");
  if (!matchesAny(expected, headers.signature)) fail("Assinatura do webhook inválida.", "FATHOM_WEBHOOK_SIGNATURE_INVALID", 401);
}
