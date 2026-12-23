import "./agenda.css";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { can } from "../lib/userAccess";
import { ClipboardCheck, Plus, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api, send } from "../lib/api";
import { useApp } from "../lib/context";
import { today, type Entity } from "../lib/types";
import { workshopIdentity, DAYS } from "../../shared/workshopIdentity";
import { VehiclePlate, VehiclePlateInput } from "../components/VehiclePlate";
import { PlatePhotoButton } from "../components/PlatePhotoButton";
import { Empty, Modal, PageHeading } from "../components/ui";

type Appointment = Entity & {
  starts_at: string; ends_at: string; plate: string; customer_name: string;
  phone: string; planned_services: string; status: "scheduled" | "arrived" | "cancelled";
  professional_id: string | null; checklist_id: string | null; brand?: string; model?: string;
};

const normalize = (value: string) => value.toUpperCase().replace(/[^A-Z0-9]/g, "");
const startOfWeek = (day: string) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - date.getUTCDay());
  return date.toISOString().slice(0, 10);
};
const shiftDate = (day: string, offset: number) => {
  const date = new Date(`${day}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
};
const labelDate = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("pt-BR", { weekday: "long", day: "2-digit", month: "long", timeZone: "UTC" });

export function Agenda() {
  const { data, session, notify } = useApp();
  const navigate = useNavigate();
  const hours = workshopIdentity(session.tenant).business_hours;
  const workingFor = (value: string) => hours.find(h =>
    h.day === new Date(`${value}T12:00:00Z`).getUTCDay() && !h.closed && h.open && h.close);
  const currentDay = today();
  const [weekDay, setWeekDay] = useState(() =>
    Array.from({ length: 7 }, (_, offset) => shiftDate(currentDay, offset)).find(workingFor) || currentDay);

  const [selected, setSelected] = useState(today());
  const [rows, setRows] = useState<Appointment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [plate, setPlate] = useState("");
  const checkedPlate = /^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(plate) ? plate : "";
  const [professional, setProfessional] = useState("");
  const [end, setEnd] = useState("");
  const [formError, setFormError] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [phone, setPhone] = useState("");
  const [time, setTime] = useState("");
  const [services, setServices] = useState("");
  const week = useMemo(() => Array.from({ length: 7 }, (_, i) => shiftDate(startOfWeek(weekDay), i)), [weekDay]);
  const openDays = week.filter(workingFor);
  const day = week.includes(selected) ? selected : (openDays.find(value => value >= weekDay) || openDays[0] || week[0]);
  const working = workingFor(day);
  const mechanics = data.professionals.filter(p => p.active && p.productive !== 0 && p.productive !== false);
  const maySchedule = can(session, "checklists.create");
  const creationUnavailable = !maySchedule ? "Seu perfil permite apenas consultar a agenda." :
    !working ? "Dia fechado para novos agendamentos." :
    day < currentDay ? "Dias anteriores não aceitam novos agendamentos." :
    !mechanics.length ? "Cadastre um profissional ativo em Cadastros > Profissionais para receber agendamentos." : "";
  const selectedDay = useRef(day);
  selectedDay.current = day;
  const loadVersion = useRef(0);
  const toMinutes = (value: string) => Number(value.slice(0, 2)) * 60 + Number(value.slice(3, 5));
  const timeLabel = (value: number) => `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
  const opening = working ? toMinutes(working.open) : 0;
  const closing = working ? toMinutes(working.close) : 0;
  const visibleRows = rows.filter(row => row.starts_at.startsWith(day) && row.status !== "cancelled");
  // A change to business hours must never make a stored booking disappear.
  const outsideHours = (row: Appointment) => {
    if (!working) return true;
    const start = toMinutes(row.starts_at.slice(11)), end = toMinutes(row.ends_at.slice(11));
    if (start < opening || end > closing) return true;
    if (!working.break_start || !working.break_end) return false;
    const pauseStart = toMinutes(working.break_start), pauseEnd = toMinutes(working.break_end);
    return (start >= pauseStart && start < pauseEnd) || (end > pauseStart && end < pauseEnd);
  };
  const outsideRows = visibleRows.filter(outsideHours);
  const boundaries = new Set([opening, closing]);
  for (let slot = opening + 30; slot < closing; slot += 30) boundaries.add(slot);
  for (const value of [working?.break_start, working?.break_end, ...rows.flatMap(row =>
    row.starts_at.startsWith(day) && row.status !== "cancelled" ? [row.starts_at.slice(11), row.ends_at.slice(11)] : [])]) {
    if (value && toMinutes(value) > opening && toMinutes(value) < closing) boundaries.add(toMinutes(value));
  }
  const times = [...boundaries].sort((a, b) => a - b);
  const slots = times.slice(0, -1);
  const gridRows = [...mechanics, ...data.professionals.filter(p =>
    !mechanics.some(m => m.id === p.id) && visibleRows.some(row => row.professional_id === p.id))];
  if (visibleRows.some(row => !gridRows.some(p => p.id === row.professional_id)))
    gridRows.push({ id: "", name: "Sem mecânico atribuído" });
  const knownVehicle = checkedPlate ? data.vehicles.find(v => normalize(String(v.plate || "")) === checkedPlate) : undefined;
  const knownCustomer = data.customers.find(c => c.id === knownVehicle?.customer_id);
  const selectedCustomer = data.customers.find(c => c.id === customerId);
  const nameQuery = customerName.trim().toLocaleLowerCase("pt-BR");
  const customerMatches = !knownVehicle && !selectedCustomer && nameQuery.length >= 2
    ? data.customers.filter(c => c.active && c.name.toLocaleLowerCase("pt-BR").includes(nameQuery)).slice(0, 6)
    : [];

  const load = async () => {
    if (selectedDay.current !== day) return;
    const version = ++loadVersion.current;
    const current = () => version === loadVersion.current && selectedDay.current === day;
    setLoading(true);
    setError("");
    try {
      const next = await api<Appointment[]>(`/agenda?date=${encodeURIComponent(day)}`);
      if (current()) setRows(next);
    } catch (e) { if (current()) setError((e as Error).message); }
    finally { if (current()) setLoading(false); }
  };
  useEffect(() => {
    setRows([]);
    void load();
    return () => { ++loadVersion.current; };
  }, [day]);

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (creationUnavailable) { setFormError(creationUnavailable); return; }
    if (plate && !checkedPlate) { setFormError("Informe uma placa brasileira válida ou deixe a placa em branco."); return; }
    if (!day || !working) { setFormError("Selecione um dia de atendimento em Configurações ou na Agenda."); return; }
    setBusy(true); setFormError("");
    try {
      await send("/agenda", { starts_at: `${day}T${time}`, ends_at: `${day}T${end}`, professional_id: professional,
        plate: checkedPlate, customer_id: knownVehicle ? undefined : customerId || undefined,
        customer_name: knownCustomer?.name || customerName,
        phone: knownCustomer?.phone || selectedCustomer?.phone || phone, planned_services: services });
      setCreating(false); setPlate(""); setCustomerName(""); setCustomerId(""); setPhone("");
      setTime(""); setEnd(""); setServices("");
      await load(); notify("Veículo agendado.");
    } catch (e) { setFormError((e as Error).message); }
    finally { setBusy(false); }
  };
  const cancel = async (row: Appointment) => {
    if (!maySchedule) return;
    if (!window.confirm(`Cancelar o agendamento de ${row.plate || row.customer_name}?`)) return;
    setBusy(true); setError("");
    try { await send(`/agenda/${row.id}/cancel`, {}); await load(); notify("Agendamento cancelado."); }
    catch (e) { setError((e as Error).message); }
    finally { setBusy(false); }
  };

  const renderBooking = (row: Appointment, outside = false) => <div key={row.id} className="agenda-booking">
                    {row.plate ? <VehiclePlate value={row.plate} compact/> : <span className="muted">Placa a informar</span>}
                    <strong>{row.starts_at.slice(11)}–{row.ends_at.slice(11)}</strong>
                    <span>{row.customer_name}</span><span>{row.planned_services}</span>
                    {outside && <span className="muted">{data.professionals.find(p => p.id === row.professional_id)?.name || "Sem mecânico atribuído"}</span>}
                    {row.status === "scheduled" && day === today() && maySchedule && session.modules?.checklists !== false && <button className="button" onClick={() => navigate(`/checklists/novo?agenda=${encodeURIComponent(row.id)}`)}><ClipboardCheck size={16}/> Checklist</button>}
                    {row.status === "scheduled" && maySchedule && <button className="button" disabled={busy} onClick={() => void cancel(row)}><X size={16}/> Cancelar</button>}
                    {row.status === "arrived" && row.checklist_id && session.modules?.checklists !== false && <button className="button" onClick={() => navigate(`/checklists/${row.checklist_id}`)}>Abrir checklist</button>}
  </div>;

  return <>
    <PageHeading eyebrow="GESTÃO" title="Agenda" description="Organize a chegada dos veículos conforme os horários de atendimento da oficina."
      actions={<button className="button primary" disabled={Boolean(creationUnavailable)} title={creationUnavailable || undefined} onClick={() => { setFormError(""); setCreating(true); }}><Plus size={17}/> Novo agendamento</button>} />
    <section className="panel agenda-panel">
      <div className="agenda-day-toolbar">
        <button className="button" onClick={() => setWeekDay(shiftDate(weekDay, -7))}>Semana anterior</button>
        <strong>{labelDate(day || weekDay)}</strong>
        <button className="button" onClick={() => setWeekDay(shiftDate(weekDay, 7))}>Próxima semana</button>
      </div>
      <div className="agenda-week" aria-label="Dias da semana">
        {week.map(value => <button key={value} className={`button ${value === day ? "primary" : ""} ${workingFor(value) ? "" : "agenda-day-closed"}`}
          aria-label={`${labelDate(value)}${workingFor(value) ? "" : " — fechado"}`} aria-pressed={value === day}
          onClick={() => setSelected(value)}>{DAYS[new Date(`${value}T12:00:00Z`).getUTCDay()].slice(0, 3)}<br/>{value.slice(8)}{!workingFor(value) && <small>Fechado</small>}</button>)}
      </div>
      <p className="muted">{working && !working.closed ? `Atendimento: ${working.open}–${working.close}${working.break_start ? ` · intervalo ${working.break_start}–${working.break_end}` : ""}` : "Dia fechado para novos agendamentos. Reservas existentes continuam disponíveis."}</p>
      {creationUnavailable && working && <p className="muted">{creationUnavailable}</p>}
      {error && <div className="error-box" role="alert">{error}</div>}
      {!loading && outsideRows.length > 0 && <section className="agenda-outside-hours" aria-label="Agendamentos fora do expediente atual">
        <h3>Agendamentos fora do expediente atual</h3>
        <p>Reservas anteriores foram preservadas. Confira os horários e, se necessário, cancele e reagende manualmente.</p>
        <div className="agenda-outside-list">{outsideRows.map(row => renderBooking(row, true))}</div>
      </section>}
      {loading ? <p>Carregando agenda...</p> : !working ? (!outsideRows.length && <Empty title="Nenhum agendamento neste dia" description="Dia fechado para novos agendamentos."/>) : !gridRows.length ? <Empty title="Nenhum mecânico ativo" description="Cadastre um profissional ativo em Cadastros > Profissionais para receber agendamentos."/> :
        <div className="agenda-grid-scroll">
          <table className="agenda-grid">
            <thead><tr><th scope="col">Mecânico</th>{slots.map(slot => <th key={slot} scope="col">{timeLabel(slot)}</th>)}</tr></thead>
            <tbody>{gridRows.map(mechanic => <tr key={mechanic.id}>
              <th scope="row">{mechanic.name}</th>
              {slots.map((slot, index) => {
                const limit = times[index + 1];
                const assigned = visibleRows.filter(row => (gridRows.some(p => p.id === row.professional_id) ? row.professional_id : "") === mechanic.id);
                const occupied = assigned.some(row => toMinutes(row.starts_at.slice(11)) < limit && toMinutes(row.ends_at.slice(11)) > slot);
                const paused = Boolean(working?.break_start && working.break_end &&
                  toMinutes(working.break_start) < limit && toMinutes(working.break_end) > slot);
                const startsHere = assigned.filter(row => !outsideHours(row) && Math.max(toMinutes(row.starts_at.slice(11)), opening) >= slot &&
                  Math.max(toMinutes(row.starts_at.slice(11)), opening) < limit);
                const canBook = !creationUnavailable && !occupied && !paused && mechanics.some(p => p.id === mechanic.id);
                return <td key={slot} className={paused ? "agenda-break" : occupied ? "agenda-occupied" : canBook ? "agenda-free agenda-bookable" : "agenda-free"}>
                  {startsHere.map(row => renderBooking(row))}
                  {canBook && <button type="button" className="agenda-slot" aria-label={`Agendar ${mechanic.name} às ${timeLabel(slot)}`} onClick={() => {
                    setProfessional(mechanic.id); setTime(timeLabel(slot)); setEnd(timeLabel(limit)); setFormError(""); setCreating(true);
                  }}>+</button>}
                </td>;
              })}
            </tr>)}</tbody>
          </table>
          <p className="agenda-legend"><span className="agenda-free">Livre</span><span className="agenda-occupied">Ocupado</span><span className="agenda-break">Intervalo</span></p>
        </div>}
    </section>
    {creating && <Modal title="Novo agendamento" onClose={() => setCreating(false)}>
      <form onSubmit={save} className="modal-body agenda-form">
        {formError && <div className="error-box" role="alert">{formError}</div>}
        {knownVehicle ? (
          <div className="agenda-found">
            <p>Veículo encontrado: {knownVehicle.brand} {knownVehicle.model} · {knownCustomer?.name}</p>
            {!knownCustomer?.phone && <label>Telefone para contato<input type="tel" value={phone} onChange={event => setPhone(event.target.value)} required/></label>}
          </div>
        ) : (
          <>
            <label>Nome do cliente<input value={customerName} onChange={event => {
              setCustomerName(event.target.value); setCustomerId("");
            }} required minLength={2} maxLength={150}/></label>
            {customerMatches.length > 0 && <div className="agenda-customer-matches" role="group" aria-label="Clientes cadastrados">
              {customerMatches.map(customer => <button key={customer.id} type="button" className="button" onClick={() => {
                setCustomerId(customer.id); setCustomerName(customer.name);
              }}>{customer.name}{customer.phone ? ` · ${customer.phone}` : ""}</button>)}
            </div>}
            {selectedCustomer && <p className="muted">Cliente cadastrado selecionado</p>}
            {!selectedCustomer?.phone && <label>{checkedPlate ? "Telefone" : "Telefone (opcional)"}<input type="tel" value={phone} onChange={event => setPhone(event.target.value)} required={Boolean(checkedPlate)}/></label>}
          </>
        )}
        <div className="plate-photo-inline"><label>Placa (opcional)<VehiclePlateInput value={plate} onChange={event => setPlate(normalize(event.target.value))} maxLength={7} placeholder="ABC1D23"/></label><PlatePhotoButton onPlate={setPlate} /></div>
        <div className="agenda-form-row">
          <label>Data<select value={day} onChange={event => setSelected(event.target.value)} required>
            <option value="">Selecione um dia de atendimento</option>
            {openDays.filter(value => value >= today()).map(value => <option key={value} value={value}>{labelDate(value)}</option>)}
          </select></label>
          <label>Mecânico<select value={professional} onChange={event => setProfessional(event.target.value)} required>
            <option value="">Selecione um mecânico</option>
            {mechanics.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select></label>
          <label>Horário inicial<input type="time" value={time} min={working?.open} max={working?.close} onChange={event => setTime(event.target.value)} required/></label>
          <label>Horário final<input type="time" value={end} min={working?.open} max={working?.close} onChange={event => setEnd(event.target.value)} required/></label>
        </div>
        <label>{checkedPlate ? "Serviços previstos" : "Serviços previstos (opcional)"}<textarea value={services} onChange={event => setServices(event.target.value)} placeholder="Descreva o relato do cliente e os serviços prováveis" required={Boolean(checkedPlate)} minLength={checkedPlate ? 2 : undefined} maxLength={2000}/></label>
        <p className="muted">A reserva pode atravessar o intervalo. Escolha o início e o fim em horários de atendimento.</p>
        <div className="modal-actions"><button className="button" type="button" onClick={() => setCreating(false)}>Voltar</button><button className="button primary" type="submit" disabled={busy}>{busy ? "Salvando..." : "Salvar agendamento"}</button></div>
      </form>
    </Modal>}
  </>;
}
