import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {isGenericCapture,expectedCaptureHeading,invalidPageTexts} from "../scripts/visual-capture-policy.mjs";
const catalog=JSON.parse(readFileSync("docs/mapeamento-visual/catalog.json","utf8"));
test("generic captures have an explicit expected page; fixture-only screenshots use dedicated drivers",()=>{
  for(const e of catalog.entries.filter(isGenericCapture)) assert.ok(expectedCaptureHeading(e) instanceof RegExp,e.id);
  assert.equal(isGenericCapture(catalog.entries.find(e=>e.id==="checklist-fotos-mobile")),false);
  for(const e of catalog.entries.filter(e=>/^hp-financeiro-/.test(e.id)))assert.equal(isGenericCapture(e),false,e.id);
  assert.equal(isGenericCapture({route:"/ordens/fixture/receber",image:"x",driver:"financial-interface"}),false);
});
test("unexpected error screens cannot be accepted as expected operational pages",()=>{
  const entry={id:"finance",route:"/financeiro/servicos"};
  for(const error of invalidPageTexts)assert.equal(expectedCaptureHeading(entry).test(error),false);
  assert.throws(()=>expectedCaptureHeading({id:"unknown",route:"/financeiro/lucro-servicos"}),/sem expectativa/);
});
