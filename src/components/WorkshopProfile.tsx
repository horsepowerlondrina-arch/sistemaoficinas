import { useUnsavedSettings } from "../lib/useUnsavedSettings";
import { useState, useEffect, useRef, type FormEvent } from "react";
import { useApp } from "../lib/context";
import { send } from "../lib/api";
import { workshopIdentity, workshopAddress, DAYS, type BusinessDay, type WorkshopIdentity } from "../../shared/workshopIdentity";
import { OrderPrint } from "./OrderPrint";
import { Field, Submit } from "./ui";
async function logoFromFile(file:File) {
 if(!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size>5*1024*1024)
   throw new Error("Selecione PNG, JPG ou WebP de até 5 MB.");
 const url=URL.createObjectURL(file);
 try {
  const image=new Image();image.src=url;
  await new Promise<void>((resolve,reject)=>{image.onload=()=>resolve();image.onerror=()=>reject(new Error("Não foi possível ler a imagem."));});
  const canvas=document.createElement("canvas"),context=canvas.getContext("2d");
  if(!context)throw new Error("Não foi possível preparar o logotipo.");
  let size=Math.min(900,Math.max(image.naturalWidth,image.naturalHeight));
  for(let attempt=0;attempt<10;attempt++){
   const scale=size/Math.max(image.naturalWidth,image.naturalHeight);
   canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
   canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
   context.clearRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,"image/png"));
   if(blob && blob.size<=200*1024) return await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();reader.onload=()=>resolve(String(reader.result));reader.onerror=()=>reject(new Error("Não foi possível preparar o logotipo."));reader.readAsDataURL(blob);
   });
   size=Math.floor(size*0.8);
  }
  throw new Error("A imagem é muito detalhada. Selecione um logotipo menor.");
 }finally{URL.revokeObjectURL(url);}
}
export function WorkshopProfile() {
 const {session,refreshSession,notify}=useApp();
 const [activeSection,setActiveSection]=useState("identificacao");
 const [draft,setDraft]=useState<WorkshopIdentity>(()=>workshopIdentity(session.tenant));
 const [batchDays,setBatchDays]=useState([1,2,3,4,5]);
 const [batchHours,setBatchHours]=useState({open:"",close:"",break_start:"",break_end:""});
 const [savedDraft,setSavedDraft]=useState(()=>JSON.stringify(draft));
 const dirty=JSON.stringify(draft)!==savedDraft;
 useUnsavedSettings(dirty);
 const [busy,setBusy]=useState(false),[uploading,setUploading]=useState(false),[error,setError]=useState("");
 const [cepBusy,setCepBusy]=useState(false),[cepMessage,setCepMessage]=useState("");
 const cepRequest=useRef<AbortController|null>(null);
 useEffect(()=>()=>cepRequest.current?.abort(),[]);
 const input=(key:keyof WorkshopIdentity,label:string,max:number,type="text")=><Field key={key} label={label}><input type={type} maxLength={max} required={key==="name"} disabled={busy} value={String(draft[key]??"")} onChange={e=>setDraft(v=>({...v,[key]:e.target.value}))}/></Field>;
 const area=(key:keyof WorkshopIdentity,label:string,max:number)=><Field key={key} label={label} full><textarea maxLength={max} rows={3} disabled={busy} value={String(draft[key]??"")} onChange={e=>setDraft(v=>({...v,[key]:e.target.value}))}/></Field>;
 async function lookupCep(){
  const postal=draft.postal_code.replace(/\D/g,"");if(!/^\d{8}$/.test(postal)){setCepMessage("Informe um CEP com 8 dígitos. O endereço pode ser preenchido manualmente.");return;}
  cepRequest.current?.abort();const controller=new AbortController();cepRequest.current=controller;
  setCepBusy(true);setCepMessage("");const timeout=setTimeout(()=>controller.abort(),8000);
  try{
   const response=await fetch("https://viacep.com.br/ws/"+postal+"/json/",{signal:controller.signal,credentials:"omit",referrerPolicy:"no-referrer"});
   if(!response.ok)throw new Error();const value=await response.json();if(value.erro)throw new Error();
   const string=(key:string)=>typeof value[key]==="string"?value[key].slice(0,150):"";
   setDraft(v=>v.postal_code.replace(/\D/g,"")===postal?{...v,street:v.street||string("logradouro"),district:v.district||string("bairro"),city:v.city||string("localidade"),state:v.state||string("uf")}:v);
   setCepMessage("Consulta concluída. Apenas campos vazios foram preenchidos; revise e edite livremente.");
  }catch{if(cepRequest.current===controller)setCepMessage("Não foi possível consultar o CEP. Preencha o endereço manualmente.");}
  finally{clearTimeout(timeout);if(cepRequest.current===controller)setCepBusy(false);}
 }
 async function save(e:FormEvent){
  e.preventDefault();if(busy||uploading)return;setBusy(true);setError("");
  try{const saved=await send("/workshop-profile",{...draft,tenant_id:session.tenant.id},"PUT");setDraft(saved);setSavedDraft(JSON.stringify(saved));await refreshSession();notify("Dados da oficina salvos. Documentos já emitidos foram preservados.");}
  catch(e){setError((e as Error).message);}finally{setBusy(false);}
 }
 function setDay(index:number,key:keyof BusinessDay,value:string|boolean){setDraft(v=>({...v,business_hours:v.business_hours.map((day,i)=>i===index?{...day,[key]:value}:day)}));}
 return <form className="workshop-profile-form" onSubmit={save}>
  <nav className="tabs settings-section-links" role="tablist" aria-label="Dados da oficina">
    {[["identificacao","Identificação"],["contatos","Contatos"],["endereco","Endereço"],["identidade","Identidade visual"],["horarios","Horários"],["prismas","Prismas"],["documentos","Documentos"]].map(([id,label])=><button key={id} type="button" role="tab" id={"perfil-tab-"+id} aria-controls={"perfil-"+id} aria-selected={activeSection===id} className={activeSection===id?"active":""} onClick={()=>setActiveSection(id)}>{label}</button>)}
  </nav>
  {activeSection==="identificacao"&&<section id="perfil-identificacao" role="tabpanel" aria-labelledby="perfil-tab-identificacao" className="panel work-order-section"><h2>Identificação</h2><div className="form-grid">
   {input("name","Nome fantasia *",150)}{input("legal_name","Razão social",200)}
   {input("document","CPF ou CNPJ",30)}{input("state_registration","Inscrição estadual",40)}{input("municipal_registration","Inscrição municipal",40)}
  </div></section>}
  {activeSection==="contatos"&&<section id="perfil-contatos" role="tabpanel" aria-labelledby="perfil-tab-contatos" className="panel work-order-section"><h2>Contatos</h2><div className="form-grid">
   {input("phone","Telefone",80,"tel")}{input("whatsapp","WhatsApp",80,"tel")}
   <button type="button" className="button" disabled={busy} onClick={()=>setDraft(v=>({...v,whatsapp:v.phone}))}>Copiar telefone para WhatsApp</button>
   {input("email","E-mail comercial",200,"email")}{input("website","Site (http:// ou https://)",300,"url")}{input("instagram","Instagram (URL do perfil)",300,"url")}
   {area("social_links","Outras redes sociais (um endereço http(s) por linha)",1000)}
  </div></section>}
  {activeSection==="endereco"&&<section id="perfil-endereco" role="tabpanel" aria-labelledby="perfil-tab-endereco" className="panel work-order-section"><h2>Endereço</h2><div className="form-grid">
   {input("postal_code","CEP",9)}<button type="button" className="button" disabled={busy||cepBusy} onClick={()=>void lookupCep()}>{cepBusy?"Consultando CEP…":"Consultar CEP"}</button>
   {cepMessage&&<p role="status">{cepMessage}</p>}
   {input("street","Logradouro",200)}{input("number","Número (opcional; pode usar s/n)",30)}{input("district","Bairro",120)}{input("complement","Complemento",150)}{input("city","Cidade",100)}{input("state","UF",2)}
   {input("address","Endereço completo (opcional; preserva o cadastro anterior)",300)}{input("maps_url","Link do Google Maps (opcional)",300,"url")}
  </div>
   <div className="info-box"><strong>Endereço que será usado nos novos documentos</strong><p>{workshopAddress(draft)||"Endereço não informado."}</p>
   {draft.address.trim() && <><p>O endereço completo tem prioridade sobre rua, número e demais campos.</p><button type="button" className="button" disabled={busy} onClick={()=>setDraft(v=>({...v,address:""}))}>Usar endereço dos campos acima</button></>}
   </div><p className="muted">O endereço completo, se informado, será usado nos documentos. A consulta envia somente o CEP ao ViaCEP e nunca impede o preenchimento manual.</p></section>}
  {activeSection==="identidade"&&<section id="perfil-identidade" role="tabpanel" aria-labelledby="perfil-tab-identidade" className="panel work-order-section"><h2>Identidade visual</h2><div className="form-grid">
   <Field label="Logotipo da oficina (PNG, JPG ou WebP · até 5 MB)" full><input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy||uploading} onChange={async e=>{
    const file=e.target.files?.[0];e.target.value="";if(!file)return;setUploading(true);setError("");
    try{const logo=await logoFromFile(file);setDraft(v=>({...v,document_logo:logo}));}catch(e){setError((e as Error).message);}finally{setUploading(false);}
   }}/></Field>
   {draft.document_logo&&<button type="button" className="button" disabled={busy||uploading} onClick={()=>setDraft(v=>({...v,document_logo:""}))}>Remover logotipo</button>}
   <Field label="Cor de destaque"><input type="color" disabled={busy} value={draft.accent_color} onChange={e=>setDraft(v=>({...v,accent_color:e.target.value}))}/></Field>
  </div><p className="muted">Uma única logo para interface e documentos. Sem imagem, serão exibidos nome e iniciais. O contraste do texto sobre a cor é ajustado automaticamente.</p></section>}
  {activeSection==="horarios"&&<section id="perfil-horarios" role="tabpanel" aria-labelledby="perfil-tab-horarios" className="panel work-order-section"><h2>Horários</h2>
   <label className="schedule-enabled"><input type="checkbox" disabled={busy} checked={draft.business_hours.length>0} onChange={e=>setDraft(v=>({...v,business_hours:e.target.checked?DAYS.map((_,day)=>({day,closed:true,open:"",close:"",break_start:"",break_end:""})):[]}))}/>Informar horários de atendimento</label>
   {draft.business_hours.length>0&&<fieldset className="business-day" disabled={busy}>
    <legend>Aplicar o mesmo horário a vários dias</legend>
    <div className="schedule-days">{[1,2,3,4,5,6,0].map(day=><label className="schedule-enabled" key={day}><input type="checkbox" checked={batchDays.includes(day)} onChange={e=>setBatchDays(days=>e.target.checked?[...days,day]:days.filter(value=>value!==day))}/><span>{DAYS[day]}</span></label>)}</div>
    <div className="form-grid">{([["open","Abertura"],["close","Fechamento"],["break_start","Início do intervalo"],["break_end","Fim do intervalo"]] as const).map(([key,label])=><Field key={key} label={label}><input type="time" value={batchHours[key]} onChange={e=>setBatchHours({...batchHours,[key]:e.target.value})}/></Field>)}</div>
    <button type="button" className="button" disabled={!batchDays.length||!batchHours.open||batchHours.close<=batchHours.open||
     (!!(batchHours.break_start||batchHours.break_end)&&!(batchHours.open<batchHours.break_start&&batchHours.break_start<batchHours.break_end&&batchHours.break_end<batchHours.close))}
     onClick={()=>setDraft(v=>({...v,business_hours:DAYS.map((_,day)=>batchDays.includes(day)?{day,closed:false,...batchHours}:
      v.business_hours.find(value=>value.day===day)??{day,closed:true,open:"",close:"",break_start:"",break_end:""})}))}>Aplicar aos dias selecionados</button>
   </fieldset>}
   <details><summary>Ver e ajustar dia por dia</summary>
   {draft.business_hours.map((day,index)=><fieldset className="business-day" key={day.day}><legend>{DAYS[day.day]}</legend>
    <label><input type="checkbox" disabled={busy} checked={day.closed} onChange={e=>setDay(index,"closed",e.target.checked)}/>Fechado</label>
    {!day.closed&&<div className="form-grid">{([["open","Abertura"],["close","Fechamento"],["break_start","Início do intervalo (opcional)"],["break_end","Fim do intervalo (opcional)"]] as const).map(([key,label])=><Field key={key} label={DAYS[day.day]+" · "+label}><input type="time" disabled={busy} required={key==="open"||key==="close"} value={day[key]} onChange={e=>setDay(index,key,e.target.value)}/></Field>)}</div>}
   </fieldset>)}
   </details>
  </section>}
  {activeSection==="prismas"&&<section id="perfil-prismas" role="tabpanel" aria-labelledby="perfil-tab-prismas" className="panel work-order-section">
   <h2>Prismas de identificação</h2>
   <div className="form-grid">
    <label className="schedule-enabled"><input type="checkbox" disabled={busy} checked={draft.roof_prism_enabled} onChange={e=>setDraft(v=>({...v,roof_prism_enabled:e.target.checked,roof_prism_count:v.roof_prism_count || 1}))}/><span>Usar prismas de identificação nos veículos</span></label>
    {draft.roof_prism_enabled && <Field label="Quantidade de prismas"><input type="number" required min={1} max={9999} disabled={busy} value={draft.roof_prism_count || ""} onChange={e=>setDraft(v=>({...v,roof_prism_count:Number(e.target.value)}))}/></Field>}
   </div>
  </section>}
  {activeSection==="documentos"&&<section id="perfil-documentos" role="tabpanel" aria-labelledby="perfil-tab-documentos" className="panel work-order-section"><h2>Documentos</h2>
   <p>Aplicados somente às novas emissões. Revisões emitidas são imutáveis; a validade comercial do orçamento não altera a validade do link compartilhado.</p><div className="form-grid">
    <label className="schedule-enabled"><input type="checkbox" disabled={busy} checked={draft.show_document_hours} onChange={e=>setDraft(v=>({...v,show_document_hours:e.target.checked}))}/><span>Mostrar horário de atendimento nos documentos</span></label>
    {area("payment_terms","Condições de pagamento",2000)}{area("warranty_text","Texto de garantia",3000)}
    <p className="muted">As condições comerciais não afastam os direitos e garantias previstos na legislação aplicável. Esse aviso acompanha os documentos e não é editável.</p>
    <Field label="Validade padrão de orçamentos em dias (0 = não informar)"><input type="number" min={0} max={365} disabled={busy} value={draft.quote_validity_days} onChange={e=>setDraft(v=>({...v,quote_validity_days:Number(e.target.value)}))}/></Field>
    {area("default_notes","Observações padrão",3000)}{area("document_footer","Rodapé dos documentos",1000)}
    {input("pix_key","Chave Pix",200)}{area("receiving_info","Informações de recebimento",2000)}
   </div><p className="muted">Informações para o cliente. Não geram cobranças, movimentações ou conciliação. Taxas e regras financeiras continuam nas abas próprias.</p>
  </section>}
  {activeSection==="documentos"&&<section className="panel work-order-section profile-document-preview"><h2>Prévia do documento antes de salvar</h2><p className="muted">Exemplo com os dados deste formulário. Não emite uma revisão e não salva alterações.</p>
   <OrderPrint order={{id:"preview",number:"Prévia",status:"quote",entered_on:new Date().toISOString().slice(0,10),items:[],discount:0}} tenant={{id:session.tenant.id,...draft}}/>
  </section>}
  {uploading&&<p role="status">Preparando logotipo…</p>}{error&&<p className="error-box" role="alert">{error}</p>}
  <div className="profile-save-footer"><p role="status">{dirty ? "Alterações não salvas." : "Dados salvos da oficina."}</p><Submit busy={busy||uploading}>Salvar dados da oficina</Submit></div>
 </form>;
}
