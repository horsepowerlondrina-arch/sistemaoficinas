import { randomBytes } from "node:crypto";
import { type DB, transaction } from "../db/transactions.js";
import { digest, type Context } from "../auth/session.js";
import { requireAdmin } from "./payments.js";
import { scoped, audit } from "./workshop.js";
import { issueDocument,readDocument,publicDocument, type HistoricalShareUnavailable, type PublicOrderDocument } from "./documents.js";
import { workshopIdentity } from "../../shared/workshopIdentity.js";
export async function createShare(db:DB,ctx:Context,record:string){
 requireAdmin(ctx);
 return transaction(db,async()=>{
  const document=await issueDocument(db,ctx,"order",record,true);
  const token=randomBytes(32).toString("hex");
  const expiresAt=Date.now()+30*24*60*60*1000;
  await db.prepare("INSERT INTO public_shares(token_hash,tenant_id,order_id,expires_at,token_value,document_revision) VALUES(?,?,?,?,?,?)").run(digest(token),ctx.tenantId,record,expiresAt,token,document.revision);
  await audit(db,ctx,"order.shared",record);
  return {
   path:"/p/"+token,
   expires_days:30,
   expires_at:new Date(expiresAt).toISOString(),
   reused:false,
   document:publicDocument(document),
   shop_name:document.shop.name,
  };
 });
}
export async function openOrderShare(db:DB,ctx:Context,record:string){
 requireAdmin(ctx);
 return transaction(db,async()=>{
  await db.lockTenantMutations?.(ctx.tenantId);
  await scoped(db,"orders",ctx.tenantId,record);
  const active=await db.prepare("SELECT token_value,expires_at FROM public_shares WHERE tenant_id=? AND order_id=? AND revoked=0 AND expires_at>? AND document_revision IS NOT NULL AND token_value IS NOT NULL ORDER BY expires_at DESC, token_hash DESC LIMIT 1").get(ctx.tenantId,record,Date.now());
  if(active && /^[a-f0-9]{64}$/.test(String(active.token_value))){
   return {path:"/p/"+active.token_value,expires_days:30,expires_at:new Date(Number(active.expires_at)).toISOString(),reused:true};
  }
  return createShare(db,ctx,record);
 });
}
export async function readShare(db:DB,token:string):Promise<(PublicOrderDocument|HistoricalShareUnavailable)|null>{
 if(!/^[a-f0-9]{64}$/.test(token))return null;
 const link=await db.prepare("SELECT tenant_id,order_id,document_revision FROM public_shares WHERE token_hash=? AND revoked=0 AND expires_at>?").get(digest(token),Date.now());
 if(!link)return null;
 await db.setRequestIdentity?.(String(link.tenant_id), "public", digest(token));
 const accessState=await db.getTenantAccessState?.(String(link.tenant_id))||"legacy";
 const modules=await db.getTenantModuleAccess?.(String(link.tenant_id));
 if(modules?.orders===false)return null;
 if(["pending_verification","blocked","archived"].includes(accessState))return null;
 const order=await scoped(db,"orders",link.tenant_id,link.order_id);
 if(link.document_revision===null || link.document_revision===undefined)return{historical_unavailable:true,shop:workshopIdentity({name:"Identidade histórica não registrada"}),payment_summary:null};
 const publicContext={tenantId:String(link.tenant_id),userId:"public",role:"owner" as const};
 if(Number(link.document_revision)===0 || !order.identity_legacy){
  const document=publicDocument(await issueDocument(db,publicContext,"order",String(link.order_id),false,true));
  return {...document,updated_at:order.public_updated_at ? String(order.public_updated_at) : undefined};
 }
 return publicDocument(await readDocument(db,publicContext,"order",String(link.order_id),Number(link.document_revision)));
}
