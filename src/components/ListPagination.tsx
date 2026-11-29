import { useState } from "react";
import { WORKSPACE_PAGE_SIZE, pageRows, pageWindow } from "../../shared/workspacePaging";
export function useListPage<T>(rows:T[],key:string) {
  const [state,setState]=useState({key,page:1});
  const result=pageRows(rows,state.key===key?state.page:1);
  return {...result,onPage:(page:number)=>setState({key,page})};
}
export function ListPagination({count,page,pageSize=WORKSPACE_PAGE_SIZE,onPage,busy=false}:{count:number;page:number;pageSize?:number;onPage:(page:number)=>void;busy?:boolean}) {
  const w=pageWindow(count,page,pageSize);
  if(w.pages<=1)return null;
  return <nav className="list-pagination" aria-label="Paginação da lista">
    <button type="button" className="button small" disabled={busy||w.page<=1} onClick={()=>onPage(w.page-1)}>Anterior</button>
    <span aria-live="polite">Página {w.page} de {w.pages} · {w.offset+1}–{Math.min(count,w.offset+pageSize)} de {count}</span>
    <button type="button" className="button small" disabled={busy||w.page>=w.pages} onClick={()=>onPage(w.page+1)}>Próxima</button>
  </nav>;
}
