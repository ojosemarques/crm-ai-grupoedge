import { describe, expect, it } from "vitest";
import { isMetaNativeTestLead, metaNativeAnswers, metaNativeResponseSchema, readableMetaNativeValue } from "./meta-native-answers";

describe("respostas nativas", () => {
  it.each([
    ["a_comunicação_com_a_população_é_pouca_ou_irregular", "A comunicação com a população é pouca ou irregular"],
    ["vereador_(a)", "Vereador (a)"],
    ["assessor/chefe_de_gabinete", "Assessor/chefe de gabinete"],
    ["de_r$_300_a_r$_500", "De R$ 300 a R$ 500"],
    ["até_3", "Até 3"],
    ["sim", "sim"],
    ["Campina Grande, Paraíba", "Campina Grande, Paraíba"],
    ["Salto_da divisa MG", "Salto_da divisa MG"],
  ])("mostra opção da Meta de forma legível: %s", (value, expected) => {
    expect(readableMetaNativeValue(value)).toBe(expected);
  });
  it("identifica somente o marcador explícito de telefone sintético da Meta", () => {
    expect(isMetaNativeTestLead({ phone_number: "<test lead: dummy data for phone_number>" })).toBe(true);
    expect(isMetaNativeTestLead({ celular: "<test lead: dummy data for celular>" }, "celular")).toBe(true);
    expect(isMetaNativeTestLead({ phone: "+5511999999999" })).toBe(false);
    expect(isMetaNativeTestLead({ phone: "incompleto" })).toBe(false);
    expect(isMetaNativeTestLead({ phone: "", comentario: "<test lead: dummy data for comentario>" })).toBe(false);
  });
  it("preserva perguntas de qualificação e evita duplicar identidade ou copiar segredos", () => {
    const form = { name: "Mandato", questions: [{ key: "full_name", type: "FULL_NAME", label: "Nome" }, { key: "phone", type: "PHONE", label: "Telefone" }, { key: "qual_é_o_desafio/atual?", type: "CUSTOM", label: "Qual é o desafio?" }, { key: "access_token", type: "CUSTOM", label: "Token" }] };
    const result = metaNativeAnswers(form, { full_name: "Nome privado", phone: "+5511999999999", "qual_é_o_desafio/atual?": "Organizar gabinete", access_token: "secret-fixture" }, "Forms Nativo");
    expect(result).toEqual({ formName: "Mandato", answers: [{ questionKey: "qual_é_o_desafio/atual?", question: "Qual é o desafio?", displayValue: "Organizar gabinete" }] });
    expect(metaNativeResponseSchema.safeParse(result).success).toBe(true);
    expect(JSON.stringify(result)).not.toContain("secret-fixture");
  });
  it("limita o tamanho e aceita somente valores escalares", () => {
    expect(metaNativeAnswers({ questions: [{ key: "a", type: "CUSTOM" }, { key: "b", type: "CUSTOM" }] }, { a: "x".repeat(3000), b: { token: "secret" } }, "Nativo").answers).toEqual([{ questionKey: "a", question: "a", displayValue: "x".repeat(2000) }]);
  });
});
