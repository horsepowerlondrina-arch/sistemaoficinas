import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import assert from "node:assert/strict";
const output=process.env.RUNNER_TEMP || "/tmp";
const required=[
  ["checklist-photo-ui/checklist-photo-mobile.png",390],
  ["checklist-photo-ui/checklist-photo-draft-preserved.png",390],
  ...["pass","pass-interest"].flatMap(mode=>["desktop","mobile"].map(view=>["financial-ui/"+mode+"-"+view+".png",view==="mobile"?390:1440])),
  ...["services","gains"].flatMap(mode=>["desktop","mobile"].map(view=>["operational-reports-ui/"+mode+"-"+view+".png",view==="mobile"?390:1440])),
  ["aud14-ui/orders-paged-desktop.png",1440],
  ["aud14-ui/orders-paged-mobile.png",390],
  ["aud14-ui/stock-movements-paged-desktop.png",1440],
  ["audit-followup-ui/session-temporary-mobile.png",390],
  ["audit-followup-ui/checklist-readonly-mobile.png",390],
  ["audit-followup-ui/finance-permissions-desktop.png",1440],
  ["audit-followup-ui/settings-billing-disabled-desktop.png",1440],
  ["audit-03-04-ui/agenda-dia-fechado-mobile.png",390],
  ["audit-03-04-ui/agenda-expediente-alterado-desktop.png",1440],
  ...["clientes","veiculos"].flatMap(kind=>[320,390,768,1440].map(width=>["audit-03-04-ui/"+kind+"-"+width+".png",width])),
];
for(const [path,width]of required){
  const png=readFileSync(resolve(output,path));
  assert.ok(png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),path);
  assert.equal(png.readUInt32BE(16),width,path+": largura inesperada");
  assert.ok(png.readUInt32BE(20)>100,path+": captura vazia");
}
console.log("AUD-05: "+required.length+" evidências de drivers dedicados verificadas.");
