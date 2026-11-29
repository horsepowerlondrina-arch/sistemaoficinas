import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ApiError, isSessionEndingError } from "../src/lib/api";
import { canOpenPath } from "../src/lib/userAccess";
import { profileDefaults, type UserProfile } from "../shared/userPermissions";
import type { Session } from "../src/lib/types";
import { workspaceLoadPolicy } from "../server/services/workspaceAccess";
import type { Context } from "../server/auth/session";
test("archived document GET has precedence without reactivating transfer API", () => {
  const source = readFileSync("server/app.ts", "utf8");
  const dedicated = source.indexOf('app.get("/api/documents/archives/:id"');
  const generic = source.indexOf('app.get("/api/documents/:kind/:id"');
  assert.ok(dedicated >= 0 && generic > dedicated);
  assert.doesNotMatch(source, /app\.(?:get|post)\(["']\/api\/data-transfer\//);
});
test("session failures distinguish absence/revocation from temporary connectivity and service failure", () => {
  assert.equal(isSessionEndingError(new ApiError("Entre na sua conta para continuar.",401,"/session")),true);
  assert.equal(isSessionEndingError(new ApiError("Acesso desativado nesta oficina.",401,"/session")),true);
  assert.equal(isSessionEndingError(new ApiError("O acesso operacional desta oficina está indisponível.",403,"/session")),true);
  for (const err of [new TypeError("Failed to fetch"),new Error("Gateway indisponível"),new ApiError("Falha",503,"/session"),new ApiError("Falha",429,"/session"),new ApiError("Falha",403,"/workspace")]) assert.equal(isSessionEndingError(err),false);
});
test("permission rules retained for every profile and assigned scope; simple receipt stays in Basic", () => {
  for (const profile of ["master","manager","advisor","mechanic","finance"] as UserProfile[]) {
    const permissions=profileDefaults(profile);
    const session: Session={role:"owner",user:{id:"fictional",name:"Fictício",email:"ficticio@example.invalid"},tenant:{id:"fictional"},tenants:[],modules:{finance:true},access:{profile,permissions,orderScope:"all",active:true,discountBps:0,discountCents:null}};
    assert.equal(canOpenPath(session,"/financeiro"),permissions["finance.view"]);
    assert.equal(canOpenPath(session,"/financeiro/pecas"),permissions["finance.profit"]);
    assert.equal(canOpenPath(session,"/financeiro/servicos"),permissions["finance.profit"]);
    assert.equal(canOpenPath(session,"/financeiro/ganhos"),permissions["finance.profit"]);
    assert.equal(canOpenPath(session,"/checklists/novo"),permissions["checklists.view"]&&permissions["checklists.create"]);
    assert.equal(canOpenPath({...session, access:{...session.access!,orderScope:"assigned"}},"/financeiro/caixa"),false);
    assert.equal(canOpenPath({...session,modules:{finance:false}},"/ordens/fixture/receber"),permissions["orders.view"]&&permissions["orders.basic_receive"]);
  }
});
test("contrast of small table headers meets AA on light surface", () => {
  const luminance = (hex: string) => hex.match(/../g)!.map(v=>parseInt(v,16)/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4).reduce((sum,v,i)=>sum+v*[0.2126,0.7152,0.0722][i],0);
  const css=readFileSync("src/styles.css","utf8");
  assert.match(css,/--muted: #596474/);
  assert.ok((luminance("fafbfc")+0.05)/(luminance("596474")+0.05)>=4.5);
});

test("workspace skips only data that the existing projection discards", () => {
  const owner = { tenantId:"fictitious",userId:"fictitious",role:"owner" } as Context;
  assert.deepEqual(workspaceLoadPolicy(owner),{finance:true,cash:true,movements:true});
  assert.deepEqual(workspaceLoadPolicy({...owner,modules:{finance:false,inventory:false}} as Context),{finance:false,cash:false,movements:false});
  const access: Context["access"] = {profile:"manager",orderScope:"assigned",permissions:profileDefaults("manager"),active:true,discountBps:0,discountCents:null};
  assert.deepEqual(workspaceLoadPolicy({...owner,access}),{finance:true,cash:false,movements:true});
  const mechanic: Context["access"] = {profile:"mechanic",orderScope:"assigned",permissions:profileDefaults("mechanic"),active:true,discountBps:0,discountCents:null};
  assert.deepEqual(workspaceLoadPolicy({...owner,access:mechanic}),{finance:false,cash:false,movements:false});
});

test("lazy routes initialize only after the React import (Vite development and production)",()=>{
 const source=readFileSync("src/main.tsx","utf8");
 assert.ok(source.indexOf("import React, { lazy, Suspense }")>=0);
 assert.ok(source.indexOf("import React, { lazy, Suspense }") < source.indexOf(" = lazy("));
});
