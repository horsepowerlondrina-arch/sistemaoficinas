import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type WorkshopIdentity } from "../../shared/workshopIdentity";

const serviceLines = 7;
const partLines = 8;

const checklistGroups = [
  [
    "Freios (pastilhas, discos, fluido)",
    "Suspensão e direção",
    "Pneus (desgaste e pressão)",
    "Alinhamento / desgaste irregular",
    "Óleo do motor (nível / condição)",
    "Arrefecimento (nível / mangueiras)",
    "Vazamentos de fluidos",
  ],
  [
    "Correias e tensionadores",
    "Luzes externas e sinalização",
    "Luzes de advertência no painel",
    "Bateria e sistema de carga",
    "Palhetas e lavador do para-brisa",
    "Filtros de ar e cabine",
    "Escapamento / ruídos anormais",
  ],
];

interface InternalOrderBudgetProps {
  shop: WorkshopIdentity;
  number: number;
  customer: string;
  vehicle: string;
  plate: string;
  years: string;
  mileage: string;
  enteredOn: string;
  problem: string;
  prism?: string;
}

// A4 with 10 mm margins and 1 mm of vertical clearance for print rounding.
const printableHeightMm = 276;
const pixelsPerMm = 96 / 25.4;

function fitInternalBudget(paper: HTMLDivElement) {
  const sheet = paper.querySelector<HTMLElement>(".internal-order-budget");
  if (!sheet) return;
  const fits = () => sheet.getBoundingClientRect().height <= printableHeightMm * pixelsPerMm;

  sheet.classList.remove("compact-complaints", "flow-complaints", "compact-layout");
  sheet.style.removeProperty("--internal-budget-scale");
  if (fits()) return;

  sheet.classList.add("compact-complaints");
  if (fits()) return;

  sheet.classList.add("flow-complaints");
  if (fits()) return;

  sheet.classList.add("compact-layout");
  if (fits()) return;

  // Long historical records can exceed today's text limit. Keep every word and
  // writing line on the same page by scaling only after all compact modes.
  let scale = 1;
  for (let attempt = 0; attempt < 4 && !fits(); attempt++) {
    scale *= printableHeightMm * pixelsPerMm / sheet.getBoundingClientRect().height * 0.98;
    sheet.style.setProperty("--internal-budget-scale", String(scale));
  }
}

function BudgetField({ label, value }: { label: string; value: string }) {
  return <div><span>{label}</span><strong>{value}</strong></div>;
}

export function InternalOrderBudgetSheet(props: InternalOrderBudgetProps) {
  return (
    <article className="internal-order-budget">
      <header className="internal-budget-header">
        <div>
          <h1>Orçamento de oficina</h1>
          <p>Ficha de inspeção e levantamento de serviços e peças · Uso interno</p>
        </div>
        {props.shop.document_logo
          ? <img src={props.shop.document_logo} alt={props.shop.name} />
          : <strong>{props.shop.name}</strong>}
      </header>

      <div className="internal-budget-identification">
        <div className={props.prism ? "internal-budget-row with-prism" : "internal-budget-row"}>
          <BudgetField label="OS" value={`#${props.number}`} />
          <BudgetField label="Cliente" value={props.customer} />
          <BudgetField label="Entrada" value={props.enteredOn} />
          {props.prism && <BudgetField label="Prisma" value={props.prism} />}
        </div>
        <div className="internal-budget-row vehicle">
          <BudgetField label="Marca / Modelo / Versão" value={props.vehicle} />
          <BudgetField label="Placa" value={props.plate} />
          <BudgetField label="Ano Fab. / Mod." value={props.years} />
          <BudgetField label="Quilometragem" value={props.mileage} />
        </div>
      </div>

      <section className="internal-budget-complaints">
        <h2>Reclamações do cliente</h2>
        <div><p>{props.problem || "Nenhum relato informado."}</p><div className="internal-budget-writing-line" /></div>
      </section>

      <section>
        <h2>Checklist de inspeção geral</h2>
        <p className="internal-budget-legend"><b>V</b> em ordem · <b>X</b> precisa de reparo · Em branco: não verificado</p>
        <div className="internal-budget-checklist">
          {checklistGroups.map((group) => (
            <table key={group[0]} aria-label="Itens de inspeção">
              <tbody>
                {group.map((item) => (
                  <tr key={item}><td>{item}</td><td><span className="internal-budget-checkbox" aria-hidden="true" /></td></tr>
                ))}
              </tbody>
            </table>
          ))}
        </div>
      </section>

      <section>
        <h2>Serviços a orçar</h2>
        <table className="internal-budget-items">
          <thead><tr><th scope="col">Descrição do serviço / diagnóstico</th></tr></thead>
          <tbody>{Array.from({ length: serviceLines }, (_, index) => <tr key={index}><td /></tr>)}</tbody>
        </table>
      </section>

      <section>
        <h2>Peças e materiais a orçar</h2>
        <table className="internal-budget-items parts">
          <colgroup><col /><col className="quantity" /><col className="reference" /></colgroup>
          <thead><tr><th scope="col">Descrição da peça</th><th scope="col">Qtd.</th><th scope="col">Código / referência</th></tr></thead>
          <tbody>{Array.from({ length: partLines }, (_, index) => <tr key={index}><td /><td /><td /></tr>)}</tbody>
        </table>
      </section>

      <footer className="internal-budget-signature">
        <div>Mecânico responsável</div><div>Data da inspeção</div>
      </footer>
    </article>
  );
}

export function InternalOrderBudgetPrint(props: InternalOrderBudgetProps) {
  const [printing, setPrinting] = useState(false);
  const paper = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!printing) return;
    let cancelled = false;
    let frame = 0;
    let timeout = 0;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done, { once: true });
    const logo = paper.current?.querySelector("img");
    const logoReady = logo ? logo.decode().catch(() => {}) : Promise.resolve();
    void Promise.race([
      logoReady,
      new Promise<void>((resolve) => { timeout = window.setTimeout(resolve, 2000); }),
    ]).then(() => {
      window.clearTimeout(timeout);
      if (!cancelled) frame = requestAnimationFrame(() => {
        if (paper.current) fitInternalBudget(paper.current);
        window.print();
      });
    });
    return () => {
      cancelled = true;
      window.clearTimeout(timeout);
      window.cancelAnimationFrame(frame);
      window.removeEventListener("afterprint", done);
    };
  }, [printing]);

  return (
    <>
      <button type="button" className="button" disabled={printing} onClick={() => setPrinting(true)}>
        Imprimir orçamento interno
      </button>
      {printing && createPortal(
        <div className="internal-order-budget-print" ref={paper}>
          <InternalOrderBudgetSheet {...props} />
        </div>,
        document.body,
      )}
    </>
  );
}
