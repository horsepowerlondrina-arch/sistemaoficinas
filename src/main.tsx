import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { PublicOrder } from "./pages/PublicOrder";
import { Activate } from "./pages/Activate";
import { isPlatformAdminAvailable } from "./platformAdminAvailability";
import { App } from "./App";
import "./styles.css";
import "./document.css";

const AcceptEmployeeInvite = lazy(() => import("./pages/AcceptEmployeeInvite").then(m => ({ default: m.AcceptEmployeeInvite })));
const ActivateWorkshop = lazy(() => import("./pages/ActivateWorkshop").then(m => ({ default: m.ActivateWorkshop })));
const RegisterWorkshop = lazy(() => import("./pages/RegisterWorkshop").then(m => ({ default: m.RegisterWorkshop })));
const RegistrationLegalDocument = lazy(() => import("./pages/RegisterWorkshop").then(m => ({ default: m.RegistrationLegalDocument })));
const PasswordReset = lazy(() => import("./pages/PasswordReset").then(m => ({ default: m.PasswordReset })));
const PlatformAdmin = lazy(() => import("./pages/PlatformAdmin").then(m => ({ default: m.PlatformAdmin })));

const platformAdminAvailable = isPlatformAdminAvailable({
  development: import.meta.env.DEV,
  enabled: import.meta.env.VITE_PLATFORM_ADMIN_ENABLED,
  allowedHosts: import.meta.env.VITE_PLATFORM_ADMIN_ALLOWED_HOSTS,
  hostname: window.location.hostname,
});

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Suspense fallback={<div className="loading-screen" role="status">Carregando página...</div>}>
      <Routes>
        <Route path="/aceitar-convite" element={<AcceptEmployeeInvite/>} />
        <Route path="/ativar" element={<Activate />} />
        <Route path="/ativar-oficina" element={<ActivateWorkshop />} />
        <Route path="/criar-oficina" element={<RegisterWorkshop />} />
        <Route path="/criar-oficina/documentos/:kind/:version" element={<RegistrationLegalDocument />} />
        <Route path="/recuperar-senha" element={<PasswordReset />} />
        <Route path="/p/:token" element={<PublicOrder />} />
        {platformAdminAvailable && <Route path="/admin/*" element={<PlatformAdmin />} />}
        <Route path="*" element={<App />} />
      </Routes>
      </Suspense>
    </BrowserRouter>
  </React.StrictMode>,
);
