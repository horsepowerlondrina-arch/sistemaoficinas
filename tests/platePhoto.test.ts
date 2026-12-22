import assert from "node:assert/strict";
import { test } from "node:test";
import { isPhotoPlate, normalizePhotoPlate, plateCandidates } from "../src/lib/platePhoto";

test("reconhece placas antigas e Mercosul, com separadores e texto ao redor", () => {
  assert.deepEqual(plateCandidates("BRASIL\nabc-1234\nXYZ 1D23"), ["ABC1234", "XYZ1D23"]);
  assert.deepEqual(plateCandidates("BRASIL ABC1D23"), ["ABC1D23"]);
  assert.deepEqual(plateCandidates("ABC\n1D23"), ["ABC1D23"]);
  assert.deepEqual(plateCandidates("ABC1D23 ABC1D23"), ["ABC1D23"]);
});
test("não apresenta placa inválida; oferece correção de um caractere para revisão", () => {
  assert.deepEqual(plateCandidates("AB0-1234"), ["ABO1234"]);
  assert.deepEqual(plateCandidates("ABC1D2S"), ["ABC1D25"]);
  assert.deepEqual(plateCandidates("1234567\nBRASIL\nABC12"), []);
  assert.equal(isPhotoPlate("ABC1234"), true);
  assert.equal(isPhotoPlate("ABC1D23"), true);
  assert.equal(isPhotoPlate("ABC1D2"), false);
  assert.equal(normalizePhotoPlate(" abc-1d23 "), "ABC1D23");
});
