import { useEffect, useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { PlatformBrand } from "../components/PlatformBrand";
import { billingPlanNames, billingPlans } from "../../shared/stripeBilling";
import { workshopLegalDocuments, type WorkshopLegalKind } from "../../shared/workshopLegal";
import "./registrationLegal.css";

type RegistrationStatus = { enabled: boolean; legal?: { terms_version: string; privacy_version: string } };
const registrationUrl = "/admin-api/workshop-registration";
const documentPath = (kind: WorkshopLegalKind, version: string) => `/criar-oficina/documentos/${kind}/${encodeURIComponent(version)}`;

async function loadRegistrationStatus(): Promise<RegistrationStatus> {
  const response = await fetch(registrationUrl, { cache: "no-store" });
  if (!response.ok) throw new Error("Cadastro indisponível.");
  return response.json();
}

function useRegistrationStatus() {
  const [status, setStatus] = useState<RegistrationStatus | null>(null);
  useEffect(() => {
    let active = true;
    void loadRegistrationStatus().then(value => { if (active) setStatus(value); })
      .catch(() => { if (active) setStatus({ enabled: false }); });
    return () => { active = false; };
  }, []);
  return { status, refresh: async () => setStatus(await loadRegistrationStatus()) };
}

export function RegisterWorkshop() {
  const { status, refresh } = useRegistrationStatus();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState(""), [error, setError] = useState("");
  const [termsAccepted, setTermsAccepted] = useState(false), [privacyAcknowledged, setPrivacyAcknowledged] = useState(false);
  const legal = status?.legal;
  const legalUnavailable = !!legal && (legal.terms_version !== workshopLegalDocuments.termos.version ||
    legal.privacy_version !== workshopLegalDocuments.privacidade.version);
  const maySubmit = !legal || (!legalUnavailable && termsAccepted && privacyAcknowledged);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (busy || !maySubmit) return;
    const form = new FormData(event.currentTarget);
    setBusy(true); setError("");
    try {
      const response = await fetch(registrationUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({
        workshop: Object.fromEntries(["name", "responsible_name", "responsible_email", "phone", "document"].map(k => [k, String(form.get(k) || "")])),
        plan_code: form.get("plan_code"),
        ...(legal ? { legal: { ...legal, terms_accepted: termsAccepted, privacy_acknowledged: privacyAcknowledged } } : {}),
      }) });
      const value = await response.json();
      if (!response.ok) {
        if (response.status === 409 && value.code === "legal_version_outdated") {
          setTermsAccepted(false);
          setPrivacyAcknowledged(false);
          await refresh().catch(() => {});
        }
        throw new Error(value.error || "Não foi possível concluir o cadastro.");
      }
      setMessage(value.message);
    } catch (cause) { setError((cause as Error).message); } finally { setBusy(false); }
  }
  return <main className="activation-page"><section className="activation-card" aria-label="Cadastro da oficina">
    <PlatformBrand /><h1>Criar minha oficina</h1>
    {!status ? <p role="status">Carregando…</p> : !status.enabled ? <p>O cadastro de oficinas ainda não está disponível.</p> : message ? <p role="status">{message}</p> : <>
      <p>Confirme seu e-mail para iniciar 14 dias de teste com os recursos do plano Premium.</p>
      <form onSubmit={submit}>
        <label>Nome da oficina<input name="name" required minLength={2} maxLength={160} disabled={busy}/></label>
        <label>Nome do responsável<input name="responsible_name" required minLength={2} maxLength={120} disabled={busy}/></label>
        <label>E-mail do responsável<input name="responsible_email" type="email" required maxLength={254} disabled={busy}/></label>
        <label>Telefone<input name="phone" type="tel" maxLength={40} disabled={busy}/></label>
        <label>CPF ou CNPJ (opcional)<input name="document" maxLength={32} disabled={busy}/></label>
        <label>Plano inicial<select name="plan_code" disabled={busy}>{billingPlans.map(p => <option key={p} value={p}>{billingPlanNames[p]}</option>)}</select></label>
        {legal && !legalUnavailable && <fieldset className="registration-legal" disabled={busy} aria-describedby="registration-legal-scope">
          <legend>Termos e privacidade</legend>
          <label><input type="checkbox" required checked={termsAccepted} onChange={event => setTermsAccepted(event.target.checked)}/>
            <span>Li e aceito os <Link to={documentPath("termos", legal.terms_version)} target="_blank" rel="noopener noreferrer">Termos de Uso</Link>.</span>
          </label>
          <label><input type="checkbox" required checked={privacyAcknowledged} onChange={event => setPrivacyAcknowledged(event.target.checked)}/>
            <span>Declaro que li a <Link to={documentPath("privacidade", legal.privacy_version)} target="_blank" rel="noopener noreferrer">Política de Privacidade</Link>.</span>
          </label>
          <p id="registration-legal-scope">Minutas exclusivas do OSDrive Testes. Os documentos abrem em nova aba. A ciência da Política não é consentimento geral.</p>
        </fieldset>}
        {(legalUnavailable || error) && <p role="alert">{legalUnavailable ? "Há uma nova edição dos documentos. Atualize a página para lê-la e confirmar novamente." : error}</p>}
        <button className="button primary" disabled={busy || !maySubmit}>{busy ? "Enviando…" : "Receber ativação por e-mail"}</button>
      </form>
    </>}
    <Link to="/inicio">Já tenho uma conta</Link>
  </section></main>;
}

export function RegistrationLegalDocument() {
  const { kind, version } = useParams();
  const { status } = useRegistrationStatus();
  const document = kind === "termos" ? workshopLegalDocuments.termos : kind === "privacidade" ? workshopLegalDocuments.privacidade : undefined;
  return <main className="activation-page"><article className="activation-card registration-legal-document">
    <PlatformBrand />
    {!status ? <p role="status">Carregando documento…</p> : !status.legal || !document || document.version !== version ? <>
      <h1>Documento indisponível</h1>
      <p>Confira os endereços da versão atual no cadastro.</p>
    </> : <>
      <h1>{document.title}</h1>
      <p><strong>Minuta · OSDrive Testes</strong> · Versão {document.version}</p>
      {document.sections.map(section => <section key={section.title}>
        <h2>{section.title}</h2>
        {section.paragraphs.map(paragraph => <p key={paragraph}>{paragraph}</p>)}
      </section>)}
    </>}
    <Link to="/criar-oficina">Voltar ao cadastro</Link>
  </article></main>;
}
