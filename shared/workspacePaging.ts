export const WORKSPACE_PAGE_SIZE=50;
export type WorkspacePage<T>={rows:T[];count:number;page:number;pageSize:number};
export function normalizePage(value:unknown) {
  const parsed=Number(value);
  return Number.isSafeInteger(parsed)&&parsed>0?Math.min(parsed,1000000):1;
}
export function pageWindow(count:number,requested:number,pageSize=WORKSPACE_PAGE_SIZE) {
  const pages=Math.max(1,Math.ceil(count/pageSize));
  const page=Math.min(normalizePage(requested),pages);
  return {page,pages,offset:(page-1)*pageSize,pageSize};
}
export function pageRows<T>(rows:T[],requested:number,pageSize=WORKSPACE_PAGE_SIZE):WorkspacePage<T>{
  const w=pageWindow(rows.length,requested,pageSize);
  return {rows:rows.slice(w.offset,w.offset+pageSize),count:rows.length,page:w.page,pageSize};
}
// Literal substring search: do not interpret % or _ as wildcards.
export const substringPattern=(value:string)=>"%"+value.toLowerCase().replace(/[!%_]/g,v=>"!"+v)+"%";
