import { VehiclePlate } from "../components/VehiclePlate";
import { useEffect, useState } from "react";
import { ListPagination } from "../components/ListPagination";
import { pageRows,type WorkspacePage } from "../../shared/workspacePaging";
import { Camera, ClipboardCheck, Plus } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { useApp } from "../lib/context";
import { can } from "../lib/userAccess";
import { dateLabel, type Entity } from "../lib/types";
import { Empty, PageHeading, SearchBox } from "../components/ui";

export function Checklists() {
  const navigate = useNavigate();
  const { session } = useApp();
  const mayCreate = can(session, "checklists.create");
  const [params] = useSearchParams();
  const orderId = params.get("order") || "";
  const initialSearch = params.get("q") || "";
  const [search, setSearch] = useState(initialSearch);
  const [requested,setRequested]=useState(1);
  const [retry,setRetry]=useState(0);
  const [result,setResult]=useState<WorkspacePage<Entity>>({rows:[],count:0,page:1,pageSize:50});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(()=>{
    setSearch(initialSearch);setRequested(1);
  },[initialSearch,orderId]);
  useEffect(() => {
    let active=true;
    const controller=new AbortController();
    setLoading(true);setError("");
    const q=new URLSearchParams({page:String(requested),q:search,order:orderId});
    const timer=window.setTimeout(()=>{
      api<WorkspacePage<Entity>|Entity[]>("/checklists?"+q,{signal:controller.signal}).then(value=>{
        if(!active)return;
        setResult(Array.isArray(value)?pageRows(value.filter(row=>(!orderId||row.order_id===orderId)&&
          `${row.plate} ${row.customer_name} ${row.vehicle_label} ${row.order_number||""} ${row.inspector}`.toLowerCase().includes(search.toLowerCase())),requested):value);
      }).catch(e=>{if(active)setError((e as Error).message);}).finally(()=>{if(active)setLoading(false);});
    },search?250:0);
    return()=>{active=false;clearTimeout(timer);controller.abort();};
  },[requested,search,orderId,retry]);
  const filtered=result.rows;
  return (
    <>
      <PageHeading
        eyebrow="ENTRADA DO VEÍCULO"
        title="Checklists"
        description="Comece pela placa, registre a entrada e deixe o sistema abrir uma OS no status Orçamento ao finalizar."
        actions={mayCreate && (
          <button
            className="button primary"
            onClick={() =>
              navigate(
                `/checklists/novo${orderId ? `?order=${encodeURIComponent(orderId)}` : ""}`,
              )
            }
          >
            <Plus size={18} />
            Novo checklist
          </button>
        )}
      />
      {error && <div className="error-box">{error}</div>}
      <section className="panel">
        <div className="table-toolbar">
          <SearchBox
            value={search}
            onChange={value=>{setSearch(value);setRequested(1);}}
            placeholder="Buscar placa, cliente, veículo ou OS..."
          />
        </div>
        {loading ? (
          <div className="checklist-loading">Carregando checklists...</div>
        ) : error ? <Empty title="Não foi possível carregar os checklists" description="Tente novamente ou altere a pesquisa." action={<button className="button" onClick={()=>setRetry(value=>value+1)}>Tentar novamente</button>}/> : filtered.length ? (
          <div className="checklist-cards">
            {filtered.map((row) => (
              <button
                type="button"
                className="checklist-card"
                key={row.id}
                onClick={() => navigate(`/checklists/${row.id}`)}
              >
                <div className="checklist-card-icon">
                  <ClipboardCheck size={22} />
                </div>
                <div className="checklist-card-main">
                  <VehiclePlate value={row.plate} compact />
                  <span>{row.vehicle_label || "Veículo"}</span>
                  <small>
                    {row.customer_name}
                    {row.order_number
                      ? ` · OS #${row.order_number}`
                      : ""}
                  </small>
                </div>
                <div className="checklist-card-meta">
                  <span className={`checklist-status ${row.status}`}>
                    {row.status === "completed" ? "Finalizado" : "Rascunho"}
                  </span>
                  <small>{dateLabel(row.created_at)}</small>
                  <small className="checklist-photo-count">
                    <Camera size={13} /> {row.photo_count || 0}
                  </small>
                </div>
              </button>
            ))}
          </div>
        ) : (
          <Empty
            title="Nenhum checklist encontrado"
            description={
              orderId
                ? "Ainda não existe checklist vinculado a esta OS."
                : mayCreate ? "Crie o primeiro checklist de entrada do veículo." : "Ainda não há checklists disponíveis para consulta."
            }
            action={mayCreate && (
              <button
                className="button"
                onClick={() =>
                  navigate(
                    `/checklists/novo${orderId ? `?order=${encodeURIComponent(orderId)}` : ""}`,
                  )
                }
              >
                <Plus size={16} />
                Novo checklist
              </button>
            )}
          />
        )}
        {!loading && !error && <ListPagination count={result.count} page={result.page} pageSize={result.pageSize} onPage={setRequested}/>}
      </section>
    </>
  );
}
