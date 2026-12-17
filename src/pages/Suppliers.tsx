import { useEffect, useState, type FormEvent } from "react";
import { Plus, Pencil, Package } from "lucide-react";
import { useApp } from "../lib/context";
import { api, send } from "../lib/api";
import { money, type Entity } from "../lib/types";
import { productLabel } from "../../shared/productIdentity";
import { SupplierFields, blankSupplier, type SupplierDraft } from "../components/SupplierFields";
import { PageHeading, SearchBox, Modal, Submit, Empty, Field } from "../components/ui";

export function Suppliers() {
  const { data, refresh, notify } = useApp();
  const [partnersTab, setPartnersTab] = useState(false);
  const [partners, setPartners] = useState<Entity[]>([]);
  const [segment, setSegment] = useState("");
  const [segmentFilter, setSegmentFilter] = useState("");
  const label = partnersTab ? "parceiro" : "fornecedor";
  const records = partnersTab ? partners : data.suppliers || [];
  const suggestions = partnersTab ? ["Retífica", "Elétrica", "Funilaria", "Guincho"] : ["Peças Motor", "Peças Geral", "Peças Elétricas", "Lubrificantes"];
  const segments = [...new Set([...suggestions, ...records.map(row => String(row.segment || "")).filter(Boolean)])].sort((a,b) => a.localeCompare(b,"pt-BR"));
  const [search,setSearch]=useState(""),[filter,setFilter]=useState("active");
  const [editing,setEditing]=useState<Entity|null|undefined>();
  const [draft,setDraft]=useState<SupplierDraft>(blankSupplier);
  const [busy,setBusy]=useState(false),[error,setError]=useState("");
  const [details,setDetails]=useState<{supplier:Entity;products:Entity[]}|null>(null);
  useEffect(() => {
    if (!partnersTab) return;
    let active = true;
    api<Entity[]>("/partners").then(rows => { if (active) setPartners(rows); })
      .catch(reason => { if (active) setError(reason.message); });
    return () => { active = false; };
  }, [partnersTab]);
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
  const rows=records.filter(s =>
    (!segmentFilter || normalize(s.segment || "") === normalize(segmentFilter)) &&
    (filter==="all" || (filter==="active" ? s.active : !s.active)) &&
    normalize([s.name,s.trade_name,s.document,s.phone,s.email,s.seller,s.segment].join(" ")).includes(normalize(search)));
  function edit(s: Entity|null) {
    setError("");setEditing(s);setSegment(s?.segment || "");setDraft({...blankSupplier(),...s,document:s?.document || ""});
  }
  async function save(e:FormEvent) {
    e.preventDefault();if(busy)return;setBusy(true);setError("");
    try {
      const resource = partnersTab ? "/partners" : "/suppliers";
      const selectedSegment = segments.find(item => normalize(item) === normalize(segment));
      await send(editing ? resource+"/"+editing.id : resource,{...draft, segment: selectedSegment || segment.trim()},editing ? "PUT" : "POST");
      if (partnersTab) setPartners(await api<Entity[]>(resource));
      else await refresh();
      setEditing(undefined);notify(partnersTab ? "Parceiro salvo." : "Fornecedor salvo.");
    } catch(e) {setError((e as Error).message);} finally {setBusy(false);}
  }
  async function show(s:Entity) {
    setError("");
    try {setDetails(await api("/suppliers/"+s.id));}
    catch(e) {setError((e as Error).message);}
  }
  return <>
    <PageHeading title={partnersTab ? "Parceiros" : "Fornecedores"} description={partnersTab ? "Contatos de prestadores de serviços da oficina." : "Dados de contato e vínculos com os produtos comprados."}
      actions={<button className="button primary" onClick={()=>edit(null)}><Plus size={17}/>Cadastrar {label}</button>} />
    <div className="panel">
      <div className="table-toolbar" role="tablist" aria-label="Fornecedores e parceiros">
        {[false,true].map(isPartner => <button key={String(isPartner)} type="button" role="tab"
          aria-selected={partnersTab===isPartner} className={partnersTab===isPartner ? "button primary" : "button"}
          onClick={()=>{setPartnersTab(isPartner);setSearch("");setSegmentFilter("");setFilter("active");setError("");}}>
          {isPartner ? "Parceiros" : "Fornecedores"}
        </button>)}
      </div>
      <div className="table-toolbar">
        <SearchBox value={search} onChange={setSearch} placeholder={`Pesquisar ${label}, CNPJ, contato ou segmento...`} />
        <select aria-label="Filtrar por segmento" value={segmentFilter} onChange={e=>setSegmentFilter(e.target.value)}>
          <option value="">Todos os segmentos</option>
          {segments.map(item=><option key={item}>{item}</option>)}
        </select>
        <select aria-label="Situação dos cadastros" value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="active">Ativos</option><option value="inactive">Inativos</option><option value="all">Todos</option>
        </select>
      </div>
      {error && editing===undefined && <p className="error-box" role="alert">{error}</p>}
      {rows.length ? <div className="table-scroll"><table><thead><tr><th>{partnersTab ? "Parceiro" : "Fornecedor"}</th><th>CPF/CNPJ</th><th>Contato</th><th>Segmento</th>{!partnersTab && <th>Produtos</th>}<th>Situação</th><th>Ações</th></tr></thead><tbody>
        {rows.map(s=><tr key={s.id}><td><strong>{s.trade_name || s.name}</strong>{s.trade_name && <div className="muted">{s.name}</div>}</td>
          <td>{s.document || "Não informado"}</td><td>{s.phone || s.email || "Não informado"}{s.seller && <div className="muted">{s.seller}</div>}</td>
          <td>{s.segment || "Sem segmento"}</td>{!partnersTab && <td>{s.product_count}</td>}<td>{s.active ? "Ativo" : "Inativo"}</td><td><div className="capture-actions">
            <button className="button" onClick={()=>edit(s)}><Pencil size={15}/>Editar</button>
            {!partnersTab && <button className="button" onClick={()=>void show(s)}><Package size={15}/>Produtos</button>}
          </div></td></tr>)}
      </tbody></table></div> : <Empty title={`Nenhum ${label} encontrado`} />}
    </div>
    {editing!==undefined && <Modal title={`${editing ? "Editar" : "Cadastrar"} ${label}`} description="Confira os dados. Inativar mantém os vínculos e as notas anteriores." onClose={()=>!busy&&setEditing(undefined)} wide>
      <form onSubmit={save}><div className="modal-body"><Field label="Segmento (opcional)" full>
          <input list="contact-segments" value={segment} maxLength={100} disabled={busy} onChange={e=>setSegment(e.target.value)} placeholder="Selecione ou digite um segmento" />
          <datalist id="contact-segments">{segments.map(item=><option key={item} value={item} />)}</datalist>
        </Field>
        <SupplierFields value={draft} onChange={setDraft} disabled={busy} />
        {error&&<p className="error-box" role="alert">{error}</p>}</div>
        <div className="modal-footer"><button type="button" className="button" disabled={busy} onClick={()=>setEditing(undefined)}>Cancelar</button><Submit busy={busy}>Salvar {label}</Submit></div>
      </form>
    </Modal>}
    {details && <Modal title={"Produtos de "+(details.supplier.trade_name || details.supplier.name)} description="Códigos do fornecedor e último custo registrado por unidade de estoque, incluindo frete e encargos da nota." onClose={()=>setDetails(null)} wide>
      <div className="modal-body">{details.products.length ? <div className="table-scroll"><table><thead><tr><th>Produto</th><th>Código do fornecedor</th><th>Último custo</th><th>Última compra</th></tr></thead><tbody>
        {details.products.map(p=><tr key={p.id}><td>{productLabel(p)}</td><td>{p.supplier_code} · {p.unit}</td><td>{p.last_cost===null ? "Não informado" : money(p.last_cost)}</td><td>{p.last_purchase_on ? p.last_purchase_on.split("-").reverse().join("/") : "Não informado"}</td></tr>)}
      </tbody></table></div> : <Empty title="Nenhum produto vinculado ainda" />}</div>
    </Modal>}
  </>;
}
