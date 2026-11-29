import { workspaceRequest } from "../shared/workspaceViews";
import {can,canOpenPath} from './lib/userAccess';
import { profileLabels } from "../shared/userPermissions";
import {ApprovalCenter} from './components/OrderAccessControls';
import { platformTitle } from "../shared/platformIdentity";
import { clearOrderFilterSession } from "./lib/orderFilterSession";
import { workshopTheme } from "../shared/workshopTheme";
import { uiModuleForPath } from "../shared/workshopModules";
import { visibleWorkshopNavigation, workshopNavGroups } from "./lib/workshopNavigation";
import { PlatformBrand } from "./components/PlatformBrand";
import { WorkshopBrand } from "./components/WorkshopBrand";
import { advanceOnEnter } from "./lib/enterNavigation";
import { timesRedirectTarget } from '../shared/serviceTabs';
import { Home } from "./pages/Home";
import { Login } from "./pages/Login";
import { Expenses, FinanceNav } from "./pages/Expenses";
import { lazy,Suspense,useEffect, useRef, useState, type CSSProperties } from "react";
import {
  NavLink,
  Route,
  Routes,
  useNavigate,
  useLocation,
  Navigate,
} from "react-router-dom";
import {
  LayoutGrid,
  FileText,
  Users,
  CarFront,
  Package,
  Wallet,
  Search,
  Bell,
  ChevronDown,
  LogOut,
  Menu,
  X,
  ArrowUpRight,
  Command,
  CheckCircle2,
  LoaderCircle,
  ArrowRight,
  CalendarDays,
  TriangleAlert,
} from "lucide-react";
import { api, send, isSessionEndingError } from "./lib/api";
import { AppContext } from "./lib/context";
import { today, initials, type Workspace, type Session } from "./lib/types";
import { Modal, SearchBox, Empty } from "./components/ui";

const CashControl = lazy(() => import("./pages/CashControl").then(m=>({default:m.CashControl})));
const PeopleRegisters = lazy(() => import("./pages/PeopleRegisters").then(m=>({default:m.PeopleRegisters})));
const Suppliers = lazy(() => import("./pages/Suppliers").then(m=>({default:m.Suppliers})));
const ServicesProfit = lazy(() => import("./pages/ServicesProfit").then(m=>({default:m.ServicesProfit})));
const GainsReport = lazy(() => import("./pages/GainsReport").then(m=>({default:m.GainsReport})));
const Services = lazy(() => import("./pages/Services").then(m=>({default:m.Services})));
const PartsProfit = lazy(() => import("./pages/PartsProfit").then(m=>({default:m.PartsProfit})));
const Dashboard = lazy(() => import("./pages/Dashboard").then(m=>({default:m.Dashboard})));
const Registers = lazy(() => import("./pages/Registers").then(m=>({default:m.Registers})));
const Orders = lazy(() => import("./pages/Orders").then(m=>({default:m.Orders})));
const OrderEditor = lazy(() => import("./pages/OrderEditor").then(m=>({default:m.OrderEditor})));
const OrderView = lazy(() => import("./pages/OrderView").then(m=>({default:m.OrderView})));
const Payment = lazy(() => import("./pages/Payment").then(m=>({default:m.Payment})));
const Checklists = lazy(() => import("./pages/Checklists").then(m=>({default:m.Checklists})));
const ChecklistEditor = lazy(() => import("./pages/ChecklistEditor").then(m=>({default:m.ChecklistEditor})));
const Agenda = lazy(() => import("./pages/Agenda").then(m=>({default:m.Agenda})));
const WorkshopSupport = lazy(() => import("./pages/WorkshopSupport").then(m=>({default:m.WorkshopSupport})));
const Stock=lazy(()=>import("./pages/Management").then(m=>({default:m.Stock})));
const Finance=lazy(()=>import("./pages/Management").then(m=>({default:m.Finance})));
const SettingsPage=lazy(()=>import("./pages/Management").then(m=>({default:m.Settings})));
export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<Workspace | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [sessionWarning, setSessionWarning] = useState(false);
  const [toast, setToast] = useState("");
  const [mobile, setMobile] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [notifications, setNotifications] = useState(false);
  const [switching, setSwitching] = useState(false);
  const navigate = useNavigate();
  const location = useLocation();
  const workspacePath = workspaceRequest(location.pathname);
  const pathRef = useRef(workspacePath);
  pathRef.current = workspacePath;
  const requestVersion = useRef(0);
  const [loadedPath, setLoadedPath] = useState("");
  const acceptWorkspace = (result: Workspace, path: string) => {
    const requested=new URLSearchParams(path.split("?")[1]||"");
    if(result.workspace_view && (result.workspace_view!==requested.get("view") ||
      (result.workspace_view==="order" && result.workspace_order!==undefined && result.workspace_order!==(requested.get("order")||""))))
      throw new Error("O servidor retornou dados de outra tela. Tente novamente.");
    setData(result);
    setLoadedPath(result.workspace_view ? path : "*");
  };
  const refresh = async () => {
    const path = pathRef.current, version = ++requestVersion.current;
    const result = await api<Workspace>(path);
    if (version !== requestVersion.current || path !== pathRef.current) return;
    acceptWorkspace(result,path);
    if (result.modules) setSession(current => current ? { ...current, modules: result.modules } : current);
  };
  const load = async () => {
    setLoading(true);
    setLoadError("");
    const path = pathRef.current, version = ++requestVersion.current;
    try {
      const [nextSession, nextData] = await Promise.all([
        api<Session>("/session"),
        api<Workspace>(path),
      ]);
      if (version !== requestVersion.current) return;
      setSession(nextSession);
      acceptWorkspace(nextData,path);
      setSessionWarning(false);
    } catch (e) {
      if(version!==requestVersion.current)return;
      if (isSessionEndingError(e)) {
        clearOrderFilterSession(sessionStorage);
        setSession(null);
        setData(null);
        setSessionWarning(false);
      }
      else setLoadError((e as Error).message);
    } finally {
      if(version===requestVersion.current)setLoading(false);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  useEffect(() => {
    if (!session || !data || loading || switching || loadedPath==="*" || loadedPath===workspacePath || loadError) return;
    let active = true;
    const path = workspacePath, version = ++requestVersion.current;
    api<Workspace>(path).then(result => {
      if (!active || version!==requestVersion.current || path!==pathRef.current) return;
      acceptWorkspace(result,path);
      if (result.modules) setSession(current=>current?{...current,modules:result.modules}:current);
    }).catch(error => {
      if (active && version===requestVersion.current && path===pathRef.current) {
        if (isSessionEndingError(error)) { clearOrderFilterSession(sessionStorage); setSession(null); setData(null); }
        else setLoadError((error as Error).message);
      }
    });
    return () => { active=false; };
  }, [workspacePath,loadedPath,session?.tenant.id,session?.user.id,loading,switching,loadError]);
  useEffect(() => {
    if (toast) {
      const timeout = setTimeout(() => setToast(""), 4500);
      return () => clearTimeout(timeout);
    }
  }, [toast]);
  useEffect(() => {
    setMobile(false);
    window.scrollTo(0, 0);
  }, [location.pathname]);
  useEffect(() => {
    const listener = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearchOpen(true);
      }
    };
    window.addEventListener("keydown", listener);
    return () => window.removeEventListener("keydown", listener);
  }, []);
  useEffect(() => {
    if (!session) return;
    document.addEventListener("keydown", advanceOnEnter);
    return () => document.removeEventListener("keydown", advanceOnEnter);
  }, [session]);
  useEffect(() => { document.title = platformTitle(session?.tenant.name); }, [session?.tenant.id, session?.tenant.name]);
  useEffect(() => {
    if (!session) return;
    let active = true, busy = false;
    const timer = window.setInterval(async () => {
      if (busy) return;
      busy = true;
      let confirmedAccessChange = false;
      try {
        const next = await api<Session>("/session");
        if (!active) return;
        confirmedAccessChange = JSON.stringify(next.access) !== JSON.stringify(session.access) ||
          JSON.stringify(next.modules) !== JSON.stringify(session.modules) ||
          next.tenant.id !== session.tenant.id || next.user.id !== session.user.id || next.role !== session.role;
        if (confirmedAccessChange || next.access?.orderScope === "assigned") {
          const path = pathRef.current, version = ++requestVersion.current;
          const nextData = await api<Workspace>(path);
          if (!active || version!==requestVersion.current || path!==pathRef.current) return;
          setSession(next);
          acceptWorkspace(nextData,path);
        }
        setSessionWarning(false);
      } catch (error) {
        if (!active) return;
        if (isSessionEndingError(error)) {
          clearOrderFilterSession(sessionStorage);
          setSession(null); setData(null); setSessionWarning(false);
        } else if (confirmedAccessChange) {
          // Never keep previously authorized data after a confirmed access change.
          setData(null);
          setLoadError("Seu acesso à oficina foi atualizado. Tente carregar novamente.");
        } else {
          setSessionWarning(true);
        }
      } finally { busy = false; }
    }, 15000);
    return () => { active = false; window.clearInterval(timer); };
  }, [session?.tenant.id, session?.user.id, session?.role, JSON.stringify(session?.access), JSON.stringify(session?.modules),workspacePath]);

  useEffect(()=>{const changed=(event:Event)=>{const target=event.target as HTMLElement;const form=target.closest('main form');if(form)form.setAttribute('data-dirty','true');};document.addEventListener('input',changed);document.addEventListener('change',changed);return()=>{document.removeEventListener('input',changed);document.removeEventListener('change',changed);};},[]);

  if (loading || switching)
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <PlatformBrand />
        <LoaderCircle className="spin loading-spinner" aria-hidden="true" />
        <p>Preparando sua oficina...</p>
      </div>
    );
  if (loadError)
    return (
      <div className="loading-screen">
        <TriangleAlert />
        <h2>Não foi possível carregar a oficina</h2>
        <p>{loadError}</p>
        <button className="button primary" onClick={load}>
          Tentar novamente
        </button>
      </div>
    );
  if (!session)
    return (
      <Login
        onLogin={async () => {
          await load();
          navigate("/inicio");
        }}
      />
    );
  if (!data) return null;
  if (loadedPath!=="*" && loadedPath!==workspacePath) return <div className="loading-screen" role="status" aria-live="polite"><PlatformBrand/><LoaderCircle className="spin loading-spinner" aria-hidden="true"/><p>Carregando os dados desta tela...</p></div>;

  const admin = session.role === "owner" || !!session.access;
  const { groups: visibleGroups, footer: visibleFooter } = visibleWorkshopNavigation(session);
  const blockedModule = ["/servicos","/tempos"].includes(location.pathname) && !can(session,"catalog.view") && can(session,"technical.view") ? "technical_catalog" : uiModuleForPath(location.pathname);
  if(!canOpenPath(session,location.pathname))return <Navigate to="/inicio" replace/>;
  if (blockedModule && session.modules?.[blockedModule] === false)
    return <Navigate to="/inicio" replace />;
  const current =
    workshopNavGroups
      .flatMap((g) => g.items)
      .find((item) => location.pathname.startsWith(item.path))?.label ||
    (location.pathname === "/inicio"
      ? "Início"
      : location.pathname === "/suporte"
        ? "Suporte"
      : location.pathname === "/configuracoes"
        ? "Configurações"
        : "Atendimento");
  const active = data.orders.filter((o) =>
    ["open", "working", "ready", "awaiting_payment"].includes(
      o.display_status || o.status,
    ),
  ).length;
  const low = data.catalog.filter(
    (p) =>
      p.kind === "product" &&
      p.active &&
      p.stock_verified !== 0 &&
      p.stock <= p.minimum_stock,
  );
  const overdue = data.receivables.filter(
    (r) => r.status === "open" && r.due_on <= today(),
  );
  const deliveries = data.orders.filter(
    (o) =>
      ["open", "working", "ready"].includes(o.status) && o.due_on <= today(),
  );
  const birthday = data.customers.filter(
    (c) => c.active && c.birthday?.slice(5) === today().slice(5),
  );
  const alertCount =
    low.length + overdue.length + deliveries.length + birthday.length;
  const switchTenant = async (tenant: string) => {
    if((document.querySelector("form[data-dirty=true]")||Number(document.documentElement.dataset.unsavedSettings)>0)&&!window.confirm("Há alterações não salvas. Deseja descartá-las para trocar de oficina?"))return;
    setSwitching(true);
    ++requestVersion.current;
    try {
      await send("/tenant", { tenant_id: tenant });
      const [s, d] = await Promise.all([
        api<Session>("/session"),
        api<Workspace>(workspaceRequest("/dashboard")),
      ]);
      setSession(s);
      acceptWorkspace(d,workspaceRequest("/dashboard"));
      navigate("/dashboard");
      setToast("Oficina alterada.");
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setSwitching(false);
    }
  };
  const results = search.trim()
    ? [
        ...data.orders
          .filter((o) =>
            `${o.number} ${o.customer_name} ${o.plate}`
              .toLowerCase()
              .includes(search.toLowerCase()),
          )
          .map((o) => ({
            id: o.id,
            label: `#${o.number} · ${o.customer_name}`,
            detail: `${o.brand} ${o.model} · ${o.plate}`,
            path: `/ordens/${o.id}`,
          })),
        ...data.customers
          .filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
          .map((c) => ({
            id: c.id,
            label: c.name,
            detail: "Cliente",
            path: `/cadastros?aba=clientes&q=${encodeURIComponent(c.name)}`,
          })),
        ...data.catalog
          .filter((c) => c.name.toLowerCase().includes(search.toLowerCase()))
          .map((c) => ({
            id: c.id,
            label: c.name,
            detail: c.kind === "product" ? "Produto" : "Serviço",
            path: `/catalogo?q=${encodeURIComponent(c.name)}`,
          })),
      ].slice(0, 10)
    : [];
  return (
    <AppContext.Provider value={{ data, session, refresh, refreshSession: async () => setSession(await api<Session>("/session")), notify: setToast }}>
      <div className="app-shell" style={workshopTheme(session.tenant) as CSSProperties}>
        {session.must_select_office&&<Modal title="Selecione a oficina" onClose={()=>{}}><div className="modal-body"><p>Escolha a oficina em que deseja trabalhar nesta sessão.</p>{session.tenants.map(t=><button key={t.id} className="button" disabled={switching} onClick={()=>void switchTenant(t.id)}>{t.name}</button>)}</div></Modal>}
        {mobile && (
          <button
            aria-label="Fechar menu"
            className="sidebar-backdrop"
            onClick={() => setMobile(false)}
          />
        )}
        <aside className={`sidebar ${mobile ? "mobile-open" : ""}`}>
          <NavLink className="brand" to="/inicio" aria-label={"Início de " + session.tenant.name}>
            <WorkshopBrand key={session.tenant.id} shop={session.tenant} />
          </NavLink>
          <NavLink
            to="/inicio"
            className={({ isActive }) => `home-nav ${isActive ? "active" : ""}`}
          >
            <LayoutGrid size={21} aria-hidden="true" />
            <span>
              Início<small>Explore as áreas do sistema</small>
            </span>
            <ArrowRight size={16} aria-hidden="true" />
          </NavLink>
          {session.tenants.length>1&&<label className="field"><span>Oficina ativa</span><select aria-label="Oficina ativa" value={session.tenant.id} disabled={switching} onChange={e=>void switchTenant(e.target.value)}>{session.tenants.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
          <nav>
            {visibleGroups.map((group) => (
              <div className="nav-group" key={group.title}>
                <h2>{group.title}</h2>
                {group.items.map(({ path, label, Icon }) => (
                  <NavLink
                    key={path}
                    to={path}
                    className={({ isActive }) =>
                      `nav-item ${isActive ? "active" : ""}`
                    }
                  >
                    <Icon size={19} aria-hidden="true" style={{ flexShrink: 0 }} />
                    <span>{label}</span>
                    {path === "/ordens" && active > 0 && <b>{active}</b>}
                  </NavLink>
                ))}
              </div>
            ))}
          </nav>
          <div className="sidebar-bottom">
            {visibleFooter.map(({ path, label, Icon }) => (
              <NavLink
                key={path}
                to={path}
                className={({ isActive }) =>
                  `nav-item ${isActive ? "active" : ""}`
                }
              >
                <Icon size={19} aria-hidden="true" style={{ flexShrink: 0 }} />
                <span>{label}</span>
              </NavLink>
            ))}
            <div className="user-card">
              <span className="user-avatar">{initials(session.user.name)}</span>
              <div>
                <strong>{session.user.name}</strong>
                <span>{session.access ? profileLabels[session.access.profile] : session.role === "owner" ? "Administrador" : "Mecânico"}</span>
              </div>
              <button
                className="icon-button"
                aria-label="Sair da conta"
                onClick={async () => {
                  try {
                    await send("/logout", {});
                    clearOrderFilterSession(sessionStorage);
                    ++requestVersion.current;
                    setSession(null);
                    setData(null);
                  } catch (e) {
                    setToast((e as Error).message);
                  }
                }}
              >
                <LogOut size={17} />
              </button>
            </div>
            <div className="software-credit"><small>Software de gestão</small><PlatformBrand compact /></div>
          </div>
        </aside>
        <div className="app-main">
          <header className="topbar">
            <div className="breadcrumb">
              <button
                className="icon-button menu-toggle"
                aria-label="Abrir menu"
                onClick={() => setMobile(true)}
              >
                <Menu size={21} />
              </button>
              <span>Painel da oficina</span>
              <span className="breadcrumb-divider">/</span>
              <strong>{current}</strong>
            </div>
            <div className="topbar-actions">
              <button
                className="global-search"
                onClick={() => {
                  setSearch("");
                  setSearchOpen(true);
                }}
              >
                <Search size={17} />
                <span>Buscar na oficina...</span>
                <kbd>⌘ K</kbd>
              </button>
              <span className="topbar-divider" />
              <button
                className="notification-button icon-button"
                aria-label={`Notificações: ${alertCount} pendências`}
                onClick={() => setNotifications(true)}
              >
                <Bell size={20} />
                {alertCount > 0 && <i />}
              </button>
              <span className="topbar-avatar">
                {initials(session.user.name)}
              </span>
            </div>
          </header>
          <main className="page-content">
            {sessionWarning && <p className="session-connection-notice" role="status">Conexão temporariamente indisponível. Seus dados nesta tela foram preservados; o sistema tentará reconectar automaticamente.</p>}
            <Suspense fallback={<p role="status" className="muted">Carregando página...</p>}>
            {!admin &&
            location.pathname !== "/inicio" &&
            !/^\/ordens(?:\/[^/]+)?$/.test(location.pathname) ? (
              <Navigate to="/ordens" replace />
            ) : !admin && location.pathname === "/ordens/nova" ? (
              <Navigate to="/ordens" replace />
            ) : (
              <Routes>
                <Route path="/aprovacoes" element={<ApprovalCenter/>}/>
                <Route path="/inicio" element={<Home />} />
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/ordens" element={<Orders />} />
                <Route path="/orcamentos" element={<Navigate to="/ordens?status=quote" replace />} />
                <Route path="/ordens/nova" element={<OrderEditor />} />
                <Route
                  path="/ordens/:id"
                  element={<OrderView key={location.pathname} />}
                />
                <Route path="/ordens/:id/editar" element={<OrderEditor />} />
                <Route
                  path="/ordens/:id/receber"
                  element={session.modules?.finance === false
                     ? <Navigate to={location.pathname.replace(/\/receber$/, "")} replace />
                     : <Payment key={location.pathname} />}
                />
                <Route path="/orcamentos/novo" element={<Navigate to="/ordens/nova?status=quote" replace />} />
                <Route path="/checklists" element={<Checklists />} />
                <Route path="/checklists/novo" element={<ChecklistEditor />} />
                <Route path="/checklists/:id" element={<ChecklistEditor />} />
                <Route path="/agenda" element={<Agenda />} />
                <Route
                  path="/clientes"
                  element={
                    <Navigate
                      replace
                      to={`/cadastros?aba=clientes&${location.search.slice(1)}`}
                    />
                  }
                />
                <Route
                  path="/veiculos"
                  element={
                    <Navigate
                      replace
                      to={`/cadastros?aba=veiculos&${location.search.slice(1)}`}
                    />
                  }
                />
                <Route
                  path="/catalogo"
                  element={<Registers key={location.key} kind="catalog" />}
                />
                <Route
                  path="/profissionais"
                  element={<Registers kind="professionals" />}
                />
                <Route path="/cadastros" element={<PeopleRegisters />} />
                <Route path="/servicos" element={admin?<Services technicalCatalogEnabled={session.modules?.technical_catalog !== false}/>:<Navigate to="/ordens" replace/>}/>
                <Route path="/fornecedores" element={admin ? <Suppliers /> : <Navigate to="/ordens" replace />} />
                <Route
                  path="/tempos"
                  element={<Navigate to={timesRedirectTarget(location.search, location.hash)} replace />}
                />
                <Route path="/financeiro/pecas" element={<PartsProfit />} />
                <Route path="/financeiro/servicos" element={<ServicesProfit />} />
                <Route path="/financeiro/ganhos" element={<GainsReport />} />
                <Route path="/estoque" element={<Stock />} />
                <Route path="/financeiro" element={<Expenses />} />
                <Route
                  path="/financeiro/receber"
                  element={
                    <>
                      <FinanceNav />
                      <Finance />
                    </>
                  }
                />
                <Route path="/financeiro/caixa" element={<CashControl />} />
                <Route
                  path="/financeiro/caixa/historico"
                  element={<Expenses cash />}
                />
                <Route path="/configuracoes" element={<SettingsPage />} />
                <Route path="/suporte" element={session.support_available?<WorkshopSupport/>:<Navigate to="/inicio" replace/>} />
                <Route path="/" element={<Navigate to="/inicio" replace />} />
                <Route
                  path="*"
                  element={
                    <Empty
                      title="Página não encontrada"
                      description="O endereço não corresponde a uma página disponível. Volte ao início."
                      action={
                        <button
                          className="button"
                          onClick={() => navigate("/inicio")}
                        >
                          Voltar ao início
                        </button>
                      }
                    />
                  }
                />
              </Routes>
            )}
            </Suspense>
          </main>
        </div>
      </div>
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={19} />
          {toast}
          <button aria-label="Fechar mensagem" onClick={() => setToast("")}>
            <X size={15} />
          </button>
        </div>
      )}
      {switching && (
        <div className="switching-overlay">
          <LoaderCircle className="spin" />
          Alternando oficina...
        </div>
      )}
      {searchOpen && (
        <Modal
          title="Buscar na oficina"
          description="Encontre ordens de serviço, clientes, produtos e serviços."
          onClose={() => setSearchOpen(false)}
        >
          <div className="modal-body">
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Digite um nome, número ou placa..."
            />
            <div className="search-results">
              {results.map((r) => (
                <button
                  key={r.id}
                  onClick={() => {
                    setSearchOpen(false);
                    navigate(r.path);
                  }}
                >
                  <div>
                    <strong>{r.label}</strong>
                    <small>{r.detail}</small>
                  </div>
                  <ArrowUpRight size={18} />
                </button>
              ))}
              {search && !results.length && <Empty />}
              {!search && (
                <p className="muted">
                  Comece a digitar para pesquisar nos dados desta oficina.
                </p>
              )}
            </div>
          </div>
        </Modal>
      )}
      {notifications && (
        <Modal
          title="Central de notificações"
          description="O que merece sua atenção hoje."
          onClose={() => setNotifications(false)}
        >
          <div className="modal-body notifications-list">
            {[
              {
                count: deliveries.length,
                title: "Entregas previstas ou atrasadas",
                detail: "Acompanhe as ordens que precisam de atenção.",
                path: "/ordens",
                Icon: CalendarDays,
              },
              {
                count: overdue.length,
                title: "Contas vencidas ou para hoje",
                detail: "Confira os recebimentos pendentes.",
                path: "/financeiro",
                Icon: Wallet,
              },
              {
                count: low.length,
                title: "Produtos no estoque mínimo",
                detail: "Planeje a reposição das peças.",
                path: "/estoque?low=1",
                Icon: Package,
              },
              {
                count: birthday.length,
                title: "Aniversariantes de hoje",
                detail: "Clientes que fazem aniversário hoje.",
                path: "/clientes",
                Icon: Users,
              },
            ]
              .filter((item) => admin || item.path === "/ordens")
              .map(({ count, title, detail, path, Icon }) => (
                <button
                  key={title}
                  onClick={() => {
                    setNotifications(false);
                    navigate(path);
                  }}
                >
                  <span className="square-icon">
                    <Icon size={21} />
                  </span>
                  <div>
                    <strong>{title}</strong>
                    <small>{detail}</small>
                  </div>
                  <b>{count}</b>
                  <ArrowUpRight size={17} />
                </button>
              ))}
          </div>
        </Modal>
      )}
    </AppContext.Provider>
  );
}
