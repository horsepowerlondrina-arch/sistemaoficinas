import { workshopIdentity } from "../../shared/workshopIdentity";
import { VehiclePlate } from "../components/VehiclePlate";
import { IssuedDocument } from "../components/IssuedDocument";
import { NumericInput } from "../components/NumericInput";
import {
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { flushSync } from "react-dom";
import {
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Printer,
  Save,
  Trash2,
} from "lucide-react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, send } from "../lib/api";
import { compressChecklistPhoto } from "../lib/checklistPhotoCompression";
import { useApp } from "../lib/context";
import { can } from "../lib/userAccess";
import type { Entity } from "../lib/types";
import { Empty, Field, PageHeading } from "../components/ui";
import { PlateField } from "../components/PlateField";
import { PrismNumberField } from "../components/PrismNumberField";
import { VehicleIdentityFields } from "../components/VehicleIdentityFields";
import { VehicleModelSelection } from "../components/VehicleModelSelection";
import { fipeFields, emptyFipe, type FipeCandidate } from "../../shared/vehicleFipe";
import { mergeVehicleLookup, lookupWouldReplaceDraft, vehicleDisplayModel } from "../../shared/vehicleIdentity";

const conditionItems = [
  "Para-brisa e vidros",
  "Rodas e pneus",
  "Retrovisores",
  "Faróis e lanternas",
  "Bateria",
  "Estepe",
  "Macaco",
  "Chave de roda",
  "Tapetes",
];
const panelItems = ["Injeção", "ABS", "Airbag", "Bateria", "Temperatura"];
const damageTypes = [
  "Risco",
  "Amassado",
  "Trinca",
  "Avaria / adicional",
] as const;

type Damage = {
  x: number;
  y: number;
  type: (typeof damageTypes)[number];
  note: string;
};

function emptyConditionMap() {
  return Object.fromEntries(conditionItems.map((item) => [item, "unchecked"]));
}
function emptyPanelMap() {
  return Object.fromEntries(panelItems.map((item) => [item, false]));
}

function SignaturePad({
  value,
  disabled,
  onChange,
}: {
  value: string;
  disabled: boolean;
  onChange: (value: string) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const context = canvas.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    if (!value) return;
    const image = new Image();
    image.onload = () =>
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    image.src = value;
  }, [value]);

  const point = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = ref.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  };
  const start = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    drawing.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    const p = point(event);
    const context = ref.current?.getContext("2d");
    if (!context) return;
    context.beginPath();
    context.moveTo(p.x, p.y);
  };
  const move = (event: ReactPointerEvent<HTMLCanvasElement>) => {
    if (disabled || !drawing.current) return;
    const p = point(event);
    const context = ref.current?.getContext("2d");
    if (!context) return;
    context.lineWidth = 3;
    context.lineCap = "round";
    context.strokeStyle = "#111";
    context.lineTo(p.x, p.y);
    context.stroke();
  };
  const end = () => {
    if (disabled || !drawing.current) return;
    drawing.current = false;
    const canvas = ref.current;
    if (canvas) onChange(canvas.toDataURL("image/png"));
  };

  return (
    <div className="signature-box">
      <canvas
        ref={ref}
        width={720}
        height={220}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
      />
      {!disabled && (
        <button
          type="button"
          className="text-button"
          onClick={() => onChange("")}
        >
          Limpar assinatura
        </button>
      )}
    </div>
  );
}

function DamageMap({
  damages,
  disabled,
  selectedType,
  onChange,
}: {
  damages: Damage[];
  disabled: boolean;
  selectedType: Damage["type"];
  onChange: (items: Damage[]) => void;
}) {
  const add = (event: ReactMouseEvent<SVGSVGElement>) => {
    if (disabled) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - rect.left) / rect.width) * 100;
    const y = ((event.clientY - rect.top) / rect.height) * 100;
    onChange([...damages, { x, y, type: selectedType, note: "" }]);
  };

  return (
    <div className="damage-map-wrap">
      <svg
        className="damage-map"
        viewBox="0 0 320 600"
        role="img"
        aria-label="Mapa de avarias do veículo"
        onClick={add}
      >
        <path
          className="damage-car-body"
          d="M110 35 Q160 12 210 35 L245 115 L258 470 Q244 550 205 575 L115 575 Q76 550 62 470 L75 115 Z"
        />
        <path
          className="damage-car-window"
          d="M105 105 Q160 72 215 105 L225 180 L95 180 Z"
        />
        <path
          className="damage-car-window"
          d="M94 205 L226 205 L233 388 L87 388 Z"
        />
        <path
          className="damage-car-window"
          d="M96 414 L224 414 L211 505 Q160 535 109 505 Z"
        />
        <line x1="72" y1="300" x2="248" y2="300" />
        {damages.map((damage, index) => (
          <g key={index} className="damage-marker" pointerEvents="none">
            <circle cx={damage.x * 3.2} cy={damage.y * 6} r="14" />
            <text
              x={damage.x * 3.2}
              y={damage.y * 6 + 5}
              textAnchor="middle"
            >
              {index + 1}
            </text>
          </g>
        ))}
      </svg>
      <p className="muted">
        Toque na região do veículo para registrar a avaria selecionada.
      </p>
    </div>
  );
}

export function ChecklistEditor() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { data, session, notify, refresh } = useApp();
  const mayEdit = can(session, "checklists.edit");
  const mayFinalize = mayEdit && can(session, "checklists.finalize");
  const orderParam = params.get("order") || "";
  const appointmentParam = params.get("agenda") || "";
  const initialOrder = data.orders.find((o) => o.id === orderParam);
  const initialVehicle = data.vehicles.find(
    (v) => v.id === initialOrder?.vehicle_id,
  );
  const initialCustomer = data.customers.find(
    (customer) => customer.id === initialVehicle?.customer_id,
  );
  const [creating, setCreating] = useState({
    order_id: initialOrder?.id || "",
    plate: initialVehicle?.plate || "",
    lookup_source: initialVehicle ? "local" : "",
    customer_id: initialCustomer?.id || "",
    customer_name: initialCustomer?.name || "",
    phone: initialCustomer?.phone || "",
    vehicle_data: {
      ...fipeFields(initialVehicle),
      brand: initialVehicle?.brand || "",
      model: initialVehicle?.model || "",
      year: initialVehicle?.year || new Date().getFullYear(),
      color: initialVehicle?.color || "",
      chassis: initialVehicle?.chassis || "",
      service_model_id: initialVehicle?.service_model_id || null,
      service_link_mode: initialVehicle?.service_link_mode || "",
    },
    km: initialOrder?.km || initialVehicle?.km || 0,
    fuel_level: 50,
    inspector: session.user.name,
  });
  const [lookupDone, setLookupDone] = useState(!!initialVehicle);
  const [appointmentPlate, setAppointmentPlate] = useState<string | null>(null);
  useEffect(() => {
    if (!appointmentParam || id) return;
    let active = true;
    api<Entity>(`/agenda/${encodeURIComponent(appointmentParam)}`).then(appointment => {
      if (!active) return;
      const vehicle = data.vehicles.find(v => v.plate === appointment.plate);
      const customer = data.customers.find(c => c.id === (vehicle?.customer_id || appointment.customer_id));
      setAppointmentPlate(appointment.plate);
      setCreating(current => ({ ...current,
        plate: appointment.plate,
        lookup_source: vehicle ? "local" : "manual",
        customer_id: customer?.id || appointment.customer_id || "",
        customer_name: customer?.name || appointment.customer_name,
        phone: customer?.phone || appointment.phone,
        vehicle_data: vehicle ? {
          ...fipeFields(vehicle), brand: vehicle.brand, model: vehicle.model,
          year: Number(vehicle.year) >= 1900 ? Number(vehicle.year) : new Date().getFullYear(), color: vehicle.color || "", chassis: vehicle.chassis || "",
          service_model_id: vehicle.service_model_id || null,
          service_link_mode: vehicle.service_link_mode || "",
        } : current.vehicle_data,
      }));
      setLookupDone(Boolean(appointment.plate));
    }).catch(e => { if (active) setError((e as Error).message); });
    return () => { active = false; };
  }, [appointmentParam, id]);
  const [plateCandidates, setPlateCandidates] = useState<FipeCandidate[]>([]);
  const [record, setRecord] = useState<Entity | null>(null);
  const [loading, setLoading] = useState(!!id);
  const [busy, setBusy] = useState(false);
  const [prismNumber, setPrismNumber] = useState(() => typeof location.state?.prismNumber === "string" ? location.state.prismNumber : "");
  const prismSettings = workshopIdentity(session.tenant);
  const [error, setError] = useState("");
  const [photoPickerActive, setPhotoPickerActive] = useState(false);
  const [photoProgress, setPhotoProgress] = useState("");
  const cameraInput = useRef<HTMLInputElement>(null);
  const galleryInput = useRef<HTMLInputElement>(null);
  const [damageType, setDamageType] =
    useState<Damage["type"]>("Risco");

  const complaintDraftKey = id
    ? JSON.stringify(["checklist-complaint", session.tenant.id, session.user.id, id])
    : "";
  const savedComplaint = useRef("");
  const recoverableComplaintKey = complaintDraftKey && `${complaintDraftKey}:recovery`;
  const readComplaintDraft = () => {
    if (!complaintDraftKey) return null;
    try {
      const raw = localStorage.getItem(recoverableComplaintKey);
      if (raw !== null) {
        const draft = JSON.parse(raw);
        if (draft.saved === savedComplaint.current && typeof draft.value === "string" &&
            draft.expiresAt > Date.now()) return draft.value;
        localStorage.removeItem(recoverableComplaintKey);
      }
    } catch {
      // A restricted browser can still allow session storage.
    }
    try {
      return sessionStorage.getItem(complaintDraftKey);
    } catch {
      return null;
    }
  };
  const rememberComplaint = (value: string) => {
    if (!complaintDraftKey) return;
    try {
      localStorage.setItem(recoverableComplaintKey, JSON.stringify({
        value, saved: savedComplaint.current, expiresAt: Date.now() + 24 * 60 * 60 * 1000,
      }));
    } catch {
      try {
        sessionStorage.setItem(complaintDraftKey, value);
      } catch {
        // Editing remains available when browser storage is restricted.
      }
      return;
    }
    try {
      sessionStorage.removeItem(complaintDraftKey);
    } catch {
      // The draft was stored for recovery.
    }
  };
  const clearComplaintDraft = () => {
    try {
      if (recoverableComplaintKey) localStorage.removeItem(recoverableComplaintKey);
    } catch {
      // The server already saved the complaint.
    }
    try {
      if (complaintDraftKey) sessionStorage.removeItem(complaintDraftKey);
    } catch {
      // The server already saved the complaint.
    }
  };

  const load = async () => {
    if (!id) return;
    setLoading(true);
    setError("");
    try {
      const next = await api<Entity>(`/checklists/${id}`);
      savedComplaint.current = next.complaint ?? "";
      setRecord({
        ...next,
        complaint: mayEdit && next.status === "draft"
          ? readComplaintDraft() ?? next.complaint ?? ""
          : next.complaint ?? "",
        conditions: { ...emptyConditionMap(), ...(next.conditions || {}) },
        panel_lights: { ...emptyPanelMap(), ...(next.panel_lights || {}) },
        damages: next.damages || [],
      });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [id]);

  useEffect(() => {
    const inputs = [cameraInput.current, galleryInput.current];
    const cancelled = () => setPhotoPickerActive(false);
    for (const input of inputs) input?.addEventListener("cancel", cancelled);
    return () => {
      for (const input of inputs) input?.removeEventListener("cancel", cancelled);
    };
  }, [record?.status]);

  const selectedCustomer = data.customers.find(
    (customer) => customer.id === creating.customer_id,
  );

  const create = async () => {
    if (!can(session, "checklists.create")) return;
    setBusy(true);
    setError("");
    try {
      const result = await send("/checklists", {
        ...creating,
        appointment_id: appointmentParam || undefined,
        order_id: creating.order_id || null,
        customer_id: creating.customer_id || null,
      });
      navigate(`/checklists/${result.id}`, { replace: true, state: { prismNumber } });
      notify("Checklist iniciado.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const payload = () => ({
    km: Number(record?.km || 0),
    fuel_level: Number(record?.fuel_level || 0),
    inspector: record?.inspector || "",
    complaint: record?.complaint || "",
    conditions: record?.conditions || {},
    accessories_notes: record?.accessories_notes || "",
    panel_lights: record?.panel_lights || {},
    panel_notes: record?.panel_notes || "",
    objects_left: record?.objects_left || "",
    functioning_notes: record?.functioning_notes || "",
    damages: record?.damages || [],
    damage_notes: record?.damage_notes || "",
    signature_data: record?.signature_data || "",
    signature_absent_reason: record?.signature_absent_reason || "",
    customer_confirmed: !!record?.customer_confirmed,
  });

  const save = async (silent = false) => {
    if (!mayEdit || !record || record.status !== "draft") return record;
    setBusy(true);
    setError("");
    try {
      const submitted = payload();
      const next = await send(
        `/checklists/${record.id}`,
        submitted,
        "PUT",
      );
      const pending = readComplaintDraft();
      savedComplaint.current = next.complaint ?? "";
      if (pending === submitted.complaint) clearComplaintDraft();
      else if (pending !== null) rememberComplaint(pending);
      setRecord(current => current?.id === record.id
        ? { ...next, complaint: current.complaint !== submitted.complaint ? current.complaint : next.complaint }
        : current);
      if (!silent) notify("Rascunho do checklist salvo.");
      return next;
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  };

  const finalize = async () => {
    if (!mayFinalize || !record || record.status !== "draft") return;
    if (!(record.photos || []).length) {
      const proceed = window.confirm(
        "Nenhuma foto foi registrada. Deseja finalizar o checklist mesmo assim?",
      );
      if (!proceed) return;
    }
    setBusy(true);
    setError("");
    try {
      await send(`/checklists/${record.id}`, payload(), "PUT");
      const next = await send(
        `/checklists/${record.id}/finalize`,
        prismSettings.roof_prism_enabled && prismNumber ? { roof_prism_number: Number(prismNumber) } : {},
      );
      clearComplaintDraft();
      setRecord(next);
      await refresh();
      if (next.created_quote && next.redirect_order_id) {
        notify(
          "Checklist finalizado. Cliente/veículo conferidos e OS criada no status Orçamento.",
        );
        navigate(`/ordens/${next.redirect_order_id}/editar`, {
          replace: true,
        });
        return;
      }
      notify("Checklist finalizado.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  // Photo mutations are persisted independently of the checklist draft.
  // Merge only the confirmed photo change into the latest local record, so
  // unsaved fields (including damage marks and signature) remain untouched.
  const appendPhoto = (checklistId: string, photo: Entity) => {
    setRecord(current => current?.id === checklistId
      ? { ...current, photos: [...(current.photos || []).filter((item: Entity) => item.id !== photo.id), photo] }
      : current);
  };

  const upload = async (files: File[]) => {
    if (!mayEdit || !files.length || !record || record.status !== "draft") {
      setPhotoPickerActive(false);
      return;
    }
    setBusy(true);
    setError("");
    const remaining = Math.max(0, 40 - (record.photos || []).length);
    const selected = files.slice(0, remaining);
    let saved = 0;
    const failed: string[] = [];
    try {
      for (const [index, file] of selected.entries()) {
        setPhotoProgress(`Enviando foto ${index + 1} de ${selected.length}...`);
        try {
          const blob = await compressChecklistPhoto(file);
          const response = await fetch(`/api/checklists/${record.id}/photos?kind=other`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "image/jpeg" },
            body: blob,
          });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error || "Não foi possível salvar a foto.");
          if (typeof result.id !== "string" || !result.id) {
            throw new Error("Não foi possível confirmar a foto salva.");
          }
          appendPhoto(record.id, { id: result.id, kind: "other", mime: "image/jpeg" });
          saved++;
        } catch (cause) {
          failed.push(`${file.name}: ${(cause as Error).message}`);
        }
      }
      if (saved) {
        notify(`${saved} ${saved === 1 ? "foto adicionada" : "fotos adicionadas"}.`);
      }
      if (files.length > selected.length) failed.push(`Limite de 40 fotos: ${files.length - selected.length} não enviada(s).`);
      if (failed.length) setError(`Algumas fotos não foram salvas: ${failed.join("; ")}`);
    } catch (cause) {
      setError((cause as Error).message);
    } finally {
      setPhotoProgress("");
      setBusy(false);
      setPhotoPickerActive(false);
    }
  };

  // Release decoded thumbnails before Android opens its camera or file picker.
  const preparePhotoPicker = () => flushSync(() => setPhotoPickerActive(true));

  const removePhoto = async (photoId: string) => {
    if (!mayEdit || !record || record.status !== "draft") return;
    setBusy(true);
    setError("");
    try {
      await send(
        `/checklists/${record.id}/photos/${photoId}`,
        {},
        "DELETE",
      );
      setRecord(current => current?.id === record.id
        ? { ...current, photos: (current.photos || []).filter((photo: Entity) => photo.id !== photoId) }
        : current);
      notify("Foto excluída.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!id) {
    const local = creating.lookup_source === "local";
    const hasCustomer =
      !!creating.customer_id || creating.customer_name.trim().length >= 2;
    const vehicleReady =
      creating.vehicle_data.brand.trim().length >= 2 &&
      creating.vehicle_data.model.trim().length >= 2 &&
      Number(creating.vehicle_data.year) >= 1900;
    const canStart =
      lookupDone &&
      creating.plate.length === 7 &&
      hasCustomer &&
      vehicleReady &&
      creating.inspector.trim().length >= 2;

    return (
      <>
        <button className="back-link" onClick={() => navigate("/checklists")}>
          ← Voltar aos checklists
        </button>
        <PageHeading
          eyebrow="CHECKLIST DE ENTRADA"
          title="Novo checklist"
          description="Comece pela placa. O sistema verifica o cadastro da oficina e, quando necessário, consulta os dados do veículo automaticamente."
        />
        {error && <div className="error-box">{error}</div>}

        <section className="panel checklist-start plate-first-start">
          {initialOrder && (
            <div className="checklist-order-context">
              Atendimento vinculado:{" "}
              <strong>
                OS #
                {initialOrder.number}
              </strong>
            </div>
          )}
          {appointmentParam && <div className="checklist-order-context">Entrada vinculada à Agenda. Confira os dados do veículo antes de iniciar.</div>}

          <div className="checklist-first-question">
            <span>1</span>
            <div>
              <strong>Qual é a placa do veículo?</strong>
              <small>
                Primeiro verificamos se o veículo e o cliente já estão cadastrados.
              </small>
            </div>
          </div>

          <PlateField
            value={creating.plate}
            showFipeSelection={false}
            disabled={!!initialOrder || Boolean(appointmentParam && appointmentPlate !== "")}
            onChange={(plate) => {
              setLookupDone(false);
              setPlateCandidates([]);
              setCreating((current) => ({
                ...current,
                plate,
                lookup_source: "",
                customer_id: appointmentParam ? current.customer_id : "",
                customer_name: appointmentParam ? current.customer_name : "",
                phone: appointmentParam ? current.phone : "",
                vehicle_data: {
                  ...emptyFipe,
                  brand: "",
                  model: "",
                  year: new Date().getFullYear(),
                  color: "",
                  chassis: "",
                  service_model_id: null,
                  service_link_mode: "",
                },
              }));
            }}
            onFound={(result) => {
              setPlateCandidates(result.fipe_candidates || []);
              if (result.selectionOnly) {
                setCreating(current => ({ ...current, vehicle_data: { ...current.vehicle_data, ...fipeFields(result.vehicle) } }));
                return;
              }
              const found = result.vehicle;
              if (result.source === "local" && found) {
                const customer = data.customers.find(
                  (item) => item.id === found.customer_id,
                );
                setCreating((current) => ({
                  ...current,
                  plate: String(found.plate || current.plate),
                  lookup_source: "local",
                  customer_id: String(found.customer_id || ""),
                  customer_name: customer?.name || "",
                  phone: customer?.phone || "",
                  vehicle_data: {
                    ...fipeFields(found),
                    brand: String(found.brand || ""),
                    model: String(found.model || ""),
                    year: Number(found.year || new Date().getFullYear()),
                    color: String(found.color || ""),
                    chassis: String(found.chassis || ""),
                    service_model_id: found.service_model_id || null,
                    service_link_mode: found.service_link_mode || "",
                  },
                  km: Number(found.km || current.km || 0),
                }));
              } else {
                if (found && lookupWouldReplaceDraft(creating.vehicle_data, found) && !window.confirm("A consulta retornou dados diferentes dos já preenchidos. Aplicar os novos dados?")) return;
                setCreating((current) => ({
                  ...current,
                  lookup_source: result.source || "manual",
                  vehicle_data: mergeVehicleLookup(current.vehicle_data, found) as typeof current.vehicle_data,
                }));
              }
              setLookupDone(true);
            }}
          />

          {!lookupDone && (
            <p className="checklist-lookup-hint">
              Informe a placa completa e toque em <b>Consultar placa</b> para
              continuar.
            </p>
          )}

          {lookupDone && (
            <>
              <div
                className={`checklist-lookup-result ${local ? "found" : "new"}`}
              >
                <strong>
                  {local
                    ? "Veículo encontrado no cadastro da oficina"
                    : "Veículo ainda não cadastrado"}
                </strong>
                <span>
                  {local
                    ? "O checklist será vinculado ao cliente e veículo existentes."
                    : "Confira os dados abaixo. O cadastro só será criado quando o checklist for finalizado."}
                </span>
              </div>

              {!local && !initialOrder && (
                <div className="form-grid checklist-customer-step">
                  <Field label="Cliente já cadastrado?" full>
                    <select
                      value={creating.customer_id}
                      onChange={(e) => {
                        const customer = data.customers.find(
                          (item) => item.id === e.target.value,
                        );
                        setCreating((current) => ({
                          ...current,
                          customer_id: e.target.value,
                          customer_name: customer?.name || "",
                          phone: customer?.phone || "",
                        }));
                      }}
                    >
                      <option value="">Não · cadastrar novo cliente ao finalizar</option>
                      {data.customers
                        .filter((customer) => customer.active)
                        .map((customer) => (
                          <option key={customer.id} value={customer.id}>
                            {customer.name}
                            {customer.phone ? ` · ${customer.phone}` : ""}
                          </option>
                        ))}
                    </select>
                  </Field>

                  {!creating.customer_id && (
                    <>
                      <Field label="Nome do cliente *">
                        <input
                          value={creating.customer_name}
                          onChange={(e) =>
                            setCreating((current) => ({
                              ...current,
                              customer_name: e.target.value,
                            }))
                          }
                        />
                      </Field>
                      <Field label="Telefone / celular">
                        <input
                          value={creating.phone}
                          onChange={(e) =>
                            setCreating((current) => ({
                              ...current,
                              phone: e.target.value,
                            }))
                          }
                        />
                      </Field>
                    </>
                  )}
                </div>
              )}

              {local && (
                <div className="checklist-linked-data">
                  <strong>{selectedCustomer?.name || creating.customer_name}</strong>
                  <span>
                    <VehiclePlate value={creating.plate} compact /> · {creating.vehicle_data.brand}{" "}
                    {vehicleDisplayModel(creating.vehicle_data)} · {creating.vehicle_data.year}
                  </span>
                </div>
              )}

              <div className="form-grid checklist-vehicle-step">
                <VehicleIdentityFields vehicle={creating.vehicle_data} disabled={local} onChange={(value) => setCreating((current) => ({ ...current, vehicle_data: value as typeof current.vehicle_data }))} km={creating.km} onKmChange={(value) => setCreating((current) => ({ ...current, km: value }))} modelPicker={!local ? <VehicleModelSelection vehicle={creating.vehicle_data} onChange={(value) => setCreating((current) => ({ ...current, vehicle_data: value as typeof current.vehicle_data }))} candidates={plateCandidates} /> : undefined} />
                {mayFinalize && prismSettings.roof_prism_enabled && (
                  <PrismNumberField count={prismSettings.roof_prism_count} value={prismNumber} onChange={setPrismNumber} disabled={busy} />
                )}
                <Field label="Nível de combustível">
                  <select
                    value={creating.fuel_level}
                    onChange={(e) =>
                      setCreating((current) => ({
                        ...current,
                        fuel_level: Number(e.target.value),
                      }))
                    }
                  >
                    <option value={0}>Vazio</option>
                    <option value={25}>1/4</option>
                    <option value={50}>1/2</option>
                    <option value={75}>3/4</option>
                    <option value={100}>Cheio</option>
                  </select>
                </Field>
                <Field label="Responsável pelo checklist *" full>
                  <input
                    value={creating.inspector}
                    onChange={(e) =>
                      setCreating((current) => ({
                        ...current,
                        inspector: e.target.value,
                      }))
                    }
                  />
                </Field>
              </div>

              <div className="panel-foot">
                <span>
                  {!creating.order_id
                    ? "Ao finalizar, o sistema confere/cria os cadastros necessários e abre uma OS no status Orçamento."
                    : "Este checklist permanecerá vinculado ao atendimento já existente."}
                </span>
                <button
                  className="button primary"
                  disabled={busy || !canStart}
                  onClick={() => void create()}
                >
                  <ClipboardCheck size={17} />
                  {busy ? "Criando..." : "Continuar checklist"}
                </button>
              </div>
            </>
          )}
        </section>
      </>
    );
  }

  if (loading)
    return (
      <div className="panel checklist-loading">Carregando checklist...</div>
    );

  if (!record)
    return (
      <Empty
        title="Checklist não encontrado"
        description={error && error !== "Checklist não encontrado" ? error : "O registro não pôde ser carregado. Verifique se ainda está disponível na oficina."}
        action={<button className="button" onClick={() => navigate("/checklists")}>Voltar aos checklists</button>}
      />
    );

  const locked = record.status === "completed" || !mayEdit;
  const set = (key: string, value: any) =>
    setRecord((current) =>
      current ? { ...current, [key]: value } : current,
    );

  return (
    <>
      <IssuedDocument key={record.id} kind="checklist" id={record.id} />
      <div className="no-print">
        <button className="back-link" onClick={() => navigate("/checklists")}>
          ← Voltar aos checklists
        </button>
        <PageHeading
          eyebrow="CHECKLIST DE ENTRADA"
          title={record.vehicle_label || "Checklist"}
          description={`${record.customer_name}${
            record.order_number
              ? ` · OS #${record.order_number}`
              : ""
          }`}
          actions={
            <>
              <Link
                className="button"
                to={`/checklists?q=${encodeURIComponent(record.plate)}`}
              >
                Consultar entradas desta placa
              </Link>

            </>
          }
        />

        {error && <div className="error-box">{error}</div>}
        {locked && (
          <div className="checklist-readonly">
            <CheckCircle2 size={18} />
            {record.status === "completed" ? "Checklist finalizado · somente leitura" : "Seu perfil permite apenas consultar este checklist."}
          </div>
        )}

        <section className="panel checklist-section">
          <div className="section-heading">
            <div>
              <h2>Dados de entrada</h2>
              <p>Cliente, veículo, painel e reclamação inicial.</p>
            </div>
          </div>
          <div className="form-grid">
            <Field label="Cliente">
              <input value={record.customer_name} disabled />
            </Field>
            <Field label="Placa">
              <VehiclePlate value={record.plate} />
            </Field>
            <Field label="Veículo" full>
              <input value={record.vehicle_label} disabled />
            </Field>
            <Field label="Quilometragem (km)">
              <NumericInput
                disabled={locked}
                type="number"
                min="0"
                value={record.km}
                onChange={(e) =>
                  set("km", Math.max(0, Number(e.target.value)))
                }
              />
            </Field>
            {!locked && mayFinalize && prismSettings.roof_prism_enabled && (
              <PrismNumberField count={prismSettings.roof_prism_count} value={prismNumber} onChange={setPrismNumber} disabled={busy} />
            )}
            <Field label="Nível de combustível">
              <select
                disabled={locked}
                value={record.fuel_level}
                onChange={(e) =>
                  set("fuel_level", Number(e.target.value))
                }
              >
                <option value={0}>Vazio</option>
                <option value={25}>1/4</option>
                <option value={50}>1/2</option>
                <option value={75}>3/4</option>
                <option value={100}>Cheio</option>
              </select>
            </Field>
            <Field label="Responsável pelo checklist *" full>
              <input
                disabled={locked}
                value={record.inspector}
                onChange={(e) => set("inspector", e.target.value)}
              />
            </Field>
            <Field label="Reclamação do cliente" full>
              <textarea
                disabled={locked}
                rows={4}
                value={record.complaint}
                onChange={(e) => {
                  rememberComplaint(e.target.value);
                  set("complaint", e.target.value);
                }}
              />
            </Field>
          </div>
        </section>

        <section className="panel checklist-section">
          <div className="section-heading">
            <div>
              <h2>Itens e acessórios</h2>
              <p>Confira os acessórios e condições visíveis na entrada.</p>
            </div>
          </div>
          <div className="condition-grid">
            {conditionItems.map((item) => (
              <label className="condition-card" key={item}>
                <span>{item}</span>
                <select
                  disabled={locked}
                  value={record.conditions?.[item] || "unchecked"}
                  onChange={(e) =>
                    set("conditions", {
                      ...record.conditions,
                      [item]: e.target.value,
                    })
                  }
                >
                  <option value="ok">OK</option>
                  <option value="issue">Avaria</option>
                  <option value="unchecked">Não verificado</option>
                </select>
              </label>
            ))}
          </div>
          <Field label="Observações dos itens" full>
            <textarea
              disabled={locked}
              rows={3}
              value={record.accessories_notes}
              onChange={(e) =>
                set("accessories_notes", e.target.value)
              }
            />
          </Field>
        </section>

        <section className="panel checklist-section">
          <div className="section-heading">
            <div>
              <h2>Painel / funcionamento</h2>
              <p>
                Registre as luzes observadas com o motor em funcionamento.
              </p>
            </div>
          </div>
          <div className="panel-light-grid">
            {panelItems.map((item) => (
              <label className="check-toggle" key={item}>
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={!!record.panel_lights?.[item]}
                  onChange={(e) =>
                    set("panel_lights", {
                      ...record.panel_lights,
                      [item]: e.target.checked,
                    })
                  }
                />
                <span>{item}</span>
              </label>
            ))}
          </div>
          <div className="form-grid">
            <Field label="Outras luzes / mensagens do painel" full>
              <textarea
                disabled={locked}
                rows={2}
                value={record.panel_notes}
                onChange={(e) => set("panel_notes", e.target.value)}
              />
            </Field>
            <Field label="Observações de funcionamento" full>
              <textarea
                disabled={locked}
                rows={3}
                value={record.functioning_notes}
                onChange={(e) =>
                  set("functioning_notes", e.target.value)
                }
              />
            </Field>
            <Field label="Objetos deixados no veículo" full>
              <textarea
                disabled={locked}
                rows={2}
                value={record.objects_left}
                onChange={(e) => set("objects_left", e.target.value)}
              />
            </Field>
          </div>
        </section>

        <section className="panel checklist-section">
          <div className="section-heading">
            <div>
              <h2>Fotos</h2>
              <p>Adicione fotos do veículo e das avarias.</p>
            </div>
          </div>

          {!locked && (
            <div className="photo-capture-bar">
              <label className="button primary">
                <Camera size={17} />
                Tirar foto
                <input
                  ref={cameraInput}
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  capture="environment"
                  disabled={busy}
                  onClick={preparePhotoPicker}
                  onChange={(e) => {
                    const files = Array.from(e.currentTarget.files || []);
                    e.currentTarget.value = "";
                    void upload(files);
                  }}
                />
              </label>
              <label className="button">
                Selecionar da galeria
                <input
                  ref={galleryInput}
                  className="sr-only"
                  type="file"
                  accept="image/*"
                  multiple
                  disabled={busy}
                  onClick={preparePhotoPicker}
                  onChange={(e) => {
                    const files = Array.from(e.currentTarget.files || []);
                    e.currentTarget.value = "";
                    void upload(files);
                  }}
                />
              </label>
            </div>
          )}

          {photoPickerActive && (
            <p className="muted" role="status">
              {photoProgress || "Abrindo fotos. As imagens do checklist reaparecem após o envio."}
              <button type="button" className="text-button" onClick={() => setPhotoPickerActive(false)}>
                Mostrar fotos
              </button>
            </p>
          )}

          {!photoPickerActive && ((record.photos || []).length ? (
            <div className="checklist-photo-grid">
              {record.photos.map((photo: Entity, index: number) => (
                <figure key={photo.id}>
                  <img
                    src={`/api/checklist-photos/${photo.id}`}
                    loading="lazy"
                    decoding="async"
                    alt={`Foto ${index + 1} do veículo`}
                  />
                  <figcaption>
                    <span>
                      Foto {index + 1}
                    </span>
                    {!locked && (
                      <button
                        type="button"
                        className="icon-button danger"
                        aria-label="Excluir foto"
                        disabled={busy}
                        onClick={() => void removePhoto(photo.id)}
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </figcaption>
                </figure>
              ))}
            </div>
          ) : (
            <p className="muted">Nenhuma foto adicionada ainda.</p>
          ))}
        </section>

        <section className="panel checklist-section">
          <div className="section-heading">
            <div>
              <h2>Mapa de avarias</h2>
              <p>Marque riscos, amassados, trincas e outras avarias.</p>
            </div>
          </div>

          {!locked && (
            <div className="damage-toolbar">
              <label>
                Tipo de avaria
                <select
                  value={damageType}
                  onChange={(e) =>
                    setDamageType(e.target.value as Damage["type"])
                  }
                >
                  {damageTypes.map((type) => (
                    <option key={type}>{type}</option>
                  ))}
                </select>
              </label>
            </div>
          )}

          <div className="damage-layout">
            <DamageMap
              damages={record.damages}
              disabled={locked}
              selectedType={damageType}
              onChange={(damages) => set("damages", damages)}
            />
            <div className="damage-list">
              {record.damages.map(
                (damage: Damage, index: number) => (
                  <div className="damage-entry" key={index}>
                    <b>{index + 1}</b>
                    <select
                      disabled={locked}
                      value={damage.type}
                      onChange={(e) =>
                        set(
                          "damages",
                          record.damages.map(
                            (item: Damage, i: number) =>
                              i === index
                                ? {
                                    ...item,
                                    type: e.target
                                      .value as Damage["type"],
                                  }
                                : item,
                          ),
                        )
                      }
                    >
                      {damageTypes.map((type) => (
                        <option key={type}>{type}</option>
                      ))}
                    </select>
                    <input
                      disabled={locked}
                      value={damage.note}
                      placeholder="Descrição da avaria"
                      onChange={(e) =>
                        set(
                          "damages",
                          record.damages.map(
                            (item: Damage, i: number) =>
                              i === index
                                ? { ...item, note: e.target.value }
                                : item,
                          ),
                        )
                      }
                    />
                    {!locked && (
                      <button
                        type="button"
                        className="icon-button danger"
                        aria-label="Excluir avaria"
                        onClick={() =>
                          set(
                            "damages",
                            record.damages.filter(
                              (_: Damage, i: number) => i !== index,
                            ),
                          )
                        }
                      >
                        <Trash2 size={15} />
                      </button>
                    )}
                  </div>
                ),
              )}
              {!record.damages.length && (
                <p className="muted">
                  Nenhuma avaria marcada no mapa.
                </p>
              )}
            </div>
          </div>

          <Field label="Observações das avarias" full>
            <textarea
              disabled={locked}
              rows={3}
              value={record.damage_notes}
              onChange={(e) => set("damage_notes", e.target.value)}
            />
          </Field>
        </section>

        <section className="panel checklist-section">
          <div className="section-heading">
            <div>
              <h2>Ciência e assinatura</h2>
              <p>
                Registre a assinatura do cliente ou o motivo da ausência.
              </p>
            </div>
          </div>

          <label className="check-toggle customer-confirm">
            <input
              type="checkbox"
              disabled={locked}
              checked={!!record.customer_confirmed}
              onChange={(e) =>
                set("customer_confirmed", e.target.checked)
              }
            />
            <span>Cliente conferiu as condições registradas</span>
          </label>

          <SignaturePad
            value={record.signature_data}
            disabled={locked}
            onChange={(value) => set("signature_data", value)}
          />

          <Field label="Motivo da ausência da assinatura" full>
            <input
              disabled={locked}
              value={record.signature_absent_reason}
              placeholder="Preencha somente se o cliente não puder assinar"
              onChange={(e) =>
                set("signature_absent_reason", e.target.value)
              }
            />
          </Field>
        </section>

        {!locked && (
          <div className="checklist-final-actions">
            <button
              className="button"
              disabled={busy}
              onClick={() => void save()}
            >
              <Save size={17} />
              {busy ? "Salvando..." : "Salvar rascunho"}
            </button>
            {mayFinalize && <button
              className="button primary"
              disabled={busy}
              onClick={() => void finalize()}
            >
              <CheckCircle2 size={17} />
              Finalizar checklist
            </button>}
          </div>
        )}
      </div>
    </>
  );
}
