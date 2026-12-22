import { itemDiscountTotal, itemGross, generalDiscount } from "../../shared/orderItemDiscount";
import { workshopIdentity } from "../../shared/workshopIdentity";
import {can} from '../lib/userAccess';
import { VehiclePlate } from "../components/VehiclePlate";
import { horsePowerExtensionEnabled } from "../../shared/horsePowerExtension";
import { NumericInput } from "../components/NumericInput";
import { RepairServicePicker, ServiceExecutionFields } from '../components/RepairServicePicker';
import { CapturePanel } from "../components/CapturePanel";
import { CatalogPicker } from "../components/CatalogPicker";
import { CustomerPicker } from "../components/CustomerPicker";
import { canShowCustomerVehicleOptions, orderVehiclesForCustomer, selectOrderCustomer, selectOrderVehicleFromCard } from "../../shared/orderEntryIdentity";
import { normalizeCustomerName, validNewCustomerPhone } from "../../shared/customerIdentity";
import { useEffect, useState } from "react";
import { useNavigate, useParams, useLocation } from "react-router-dom";
import {
  ArrowLeft,
  Plus,
  Trash2,
  Check,
  CarFront,
  UserRound,
  Wrench,
  Package,
  ArrowRight,
  Save,
  Pencil,
} from "lucide-react";
import { useApp } from "../lib/context";
import { SupplierCartButton } from "../components/SupplierCartButton";
import { send } from "../lib/api";
import { saveOrderAndRefresh } from "../lib/orderSaveFlow";
import { PlateField } from "../components/PlateField";
import { PlatePhotoButton } from "../components/PlatePhotoButton";
import { fipeFields, type FipeCandidate } from "../../shared/vehicleFipe";
import { mergeVehicleLookup, lookupWouldReplace, vehicleDisplayModel } from "../../shared/vehicleIdentity";
import { PrismNumberField } from "../components/PrismNumberField";
import { VehicleIdentityFields } from "../components/VehicleIdentityFields";
import { VehicleModelSelection } from "../components/VehicleModelSelection";
import { RegisterModal } from "./Registers";
import { money, today, statusLabel, type Entity } from "../lib/types";
import {
  PageHeading,
  Field,
  Badge,
  Modal,
  Submit,
  Empty,
} from "../components/ui";
export function OrderEditor() {
  const { id } = useParams();
  const { data } = useApp();
  const location = useLocation();
  const isNew = !id || id === "nova";
  const order = isNew ? undefined : data.orders.find((o) => o.id === id);
  if (!isNew && !order)
    return (
      <Empty
        title="Ordem não encontrada"
        description="Este atendimento não está disponível na oficina selecionada."
      />
    );
  return (
    <Editor
      key={
        order
          ? `${order.id}:${order.status}`
          : `${location.pathname}:${location.search}`
      }
      order={order}
      quote={
        ["quote", "awaiting_approval"].includes(order?.status || "") ||
        location.pathname.startsWith("/orcamentos") ||
        !order
      }
    />
  );
}
function Editor({ order, quote }: { order?: Entity; quote: boolean }) {
  const { data, session, refresh, notify } = useApp();
  const admin = can(session,"orders.edit");
  const prismSettings = workshopIdentity(session.tenant);
  const [prismNumber, setPrismNumber] = useState(String(order?.roof_prism_number ?? ""));
  const prismChange = () => prismSettings.roof_prism_enabled &&
    prismNumber !== String(order?.roof_prism_number ?? "")
    ? { roof_prism_number: prismNumber ? Number(prismNumber) : null } : {};
  const financeEnabled = session.modules?.finance !== false;
  const navigate = useNavigate();
  const [form, setForm] = useState({
    guest_name: order?.guest_name || "",
    guest_plate: order?.guest_plate || "",
    guest_vehicle: order?.guest_vehicle || "",
    customer_id: order?.customer_id || "",
    vehicle_id: order?.vehicle_id || "",
    status: order?.status || "quote",
    entered_on: order?.entered_on || today(),
    due_on: ["quote", "awaiting_approval"].includes(order?.status || "") ? "" : order?.due_on || (quote ? "" : today()),
    km: order?.km || 0,
    problem: order?.problem || "",
    notes: order?.notes || "",
    discount: generalDiscount(order?.discount || 0, order?.items || []),
    items: (order?.items || []) as Entity[],
  });
  const editorLocation = useLocation();
  const initialCapture = new URLSearchParams(editorLocation.search).get(
    "capturar",
  );
  const [savedId, setSavedId] = useState<string | undefined>(order?.id);
  const [captureSource, setCaptureSource] = useState<"sky" | null>(
    initialCapture === "sky" && horsePowerExtensionEnabled(session.tenant.id) ? "sky" : null,
  );
  const [lookupPlate, setLookupPlate] = useState(
    order?.plate || order?.guest_plate || "",
  );

  const [customerName, setCustomerName] = useState(
    data.customers.find((c) => c.id === order?.customer_id)?.name ||
      order?.guest_name ||
      "",
  );
  const [customerPhone, setCustomerPhone] = useState(
    data.customers.find((c) => c.id === order?.customer_id)?.phone || "",
  );
  const initialVehicle = data.vehicles.find((v) => v.id === order?.vehicle_id);
  const [lookedUp, setLookedUp] = useState<Record<string, any>>(() => initialVehicle || {
    model: !order?.vehicle_id && !order?.guest_plate ? order?.guest_vehicle || "" : "",
  });
  const [plateCandidates, setPlateCandidates] = useState<FipeCandidate[]>([]);
  const [tab, setTab] = useState<"details" | "product" | "service" | "notes">(
    initialCapture && order ? "product" : "details",
  );
  const itemKind = tab === "service" ? "service" : "product";
  const [serviceModelId,setServiceModelId]=useState(data.vehicles.find(v=>v.id===order?.vehicle_id)?.service_model_id||'');
  const [serviceModelTouched,setServiceModelTouched]=useState(false);
  const handleServiceModelChange=(id:string)=>{setServiceModelId(id);setServiceModelTouched(true);};
  const storedServiceModelId=data.vehicles.find(v=>v.id===form.vehicle_id)?.service_model_id||'';
  useEffect(()=>{setServiceModelId(storedServiceModelId);setServiceModelTouched(false);},[form.vehicle_id,lookupPlate,storedServiceModelId]);
  const [pick, setPick] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [discountItemId, setDiscountItemId] = useState<string | null>(null);
  const discountItem = form.items.find(item => item.id === discountItemId);
  const [approvalItemId, setApprovalItemId] = useState<string | null>(null);
  const approvalItem = form.items.find(item => item.id === approvalItemId);
  const rejectedItems = form.items.filter(item => item.not_approved);
  const [approvalDueOn, setApprovalDueOn] = useState("");
  const [statusPicker, setStatusPicker] = useState(false);
  const [reversalReason, setReversalReason] = useState("");
  const basicPaidReopen = !financeEnabled && order?.status === "completed" && order.payment_status === "paid" && Boolean(confirm) && confirm !== "completed";
  const [discountMode, setDiscountMode] = useState<"money" | "percent">(
    "money",
  );
  const [discountPercent, setDiscountPercent] = useState(0);
  const [quickCreate, setQuickCreate] = useState<"vehicles" | "catalog" | null>(
    null,
  );
  const [editingLinkedVehicle, setEditingLinkedVehicle] = useState(false);
  const [editingProduct, setEditingProduct] = useState<{
    itemId: string;
    record: Entity;
  } | null>(null);
  const [editingService, setEditingService] = useState<Entity | null>(null);
  const locked = order && ["completed", "cancelled"].includes(order.status);
  const set = (key: string, value: any) =>
    setForm((f) => ({ ...f, [key]: value }));
  const products = form.items
    .filter((i) => i.kind === "product" && !i.not_approved)
    .reduce((s, i) => s + i.price * i.quantity, 0);
  const services = form.items
    .filter((i) => i.kind === "service" && !i.not_approved)
    .reduce((s, i) => s + i.price * i.quantity, 0);
  const subtotal = products + services;
  const courtesy = itemDiscountTotal(form.items);
  const chargeableSubtotal = subtotal - courtesy;
  const general = Math.min(form.discount, chargeableSubtotal);
  const total = chargeableSubtotal - general;
  useEffect(() => {
    if (discountMode !== "percent") {
      setForm(current => current.discount > chargeableSubtotal ? { ...current, discount: chargeableSubtotal } : current);
      return;
    }
    const discount = Math.min(
      chargeableSubtotal,
      Math.round(
        (chargeableSubtotal * Math.max(0, Math.min(100, discountPercent))) / 100,
      ),
    );
    setForm((current) =>
      current.discount === discount ? current : { ...current, discount },
    );
  }, [discountMode, discountPercent, chargeableSubtotal]);
  const customer = data.customers.find((c) => c.id === form.customer_id);
  const vehicle = data.vehicles.find((v) => v.id === form.vehicle_id);
  const [vehicleQuery, setVehicleQuery] = useState("");
  const normalizedVehicleQuery = normalizeCustomerName(vehicleQuery);
  const customerVehicles = orderVehiclesForCustomer(data.vehicles, form.customer_id, form.vehicle_id).filter(item =>
    normalizeCustomerName([item.plate, item.brand, vehicleDisplayModel(item), customer?.name].join(" ")).includes(normalizedVehicleQuery));
  const showCustomerVehicleOptions = canShowCustomerVehicleOptions(!!order, form.customer_id, !!locked);
  const add = () => {
    const item = data.catalog.find((c) => c.id === pick);
    if (!item) return;
    const existing = form.items.findIndex((i) => i.catalog_id === pick);
    if (existing >= 0)
      set(
        "items",
        form.items.map((i, index) =>
          index === existing ? { ...i, quantity: i.quantity + 1 } : i,
        ),
      );
    else
      set("items", [
        ...form.items,
        {
          id: crypto.randomUUID(),
          catalog_id: item.id,
          kind: item.kind,
          name: item.name,
          quantity: 1,
          price: item.price,
          cost: item.cost,
          professional_id: "",
        },
      ]);
    setPick("");
  };
  const changeItem = (index: number, key: string, value: any) =>
    set(
      "items",
      form.items.map((i, n) => (n === index ? { ...i, [key]: value } : i)),
    );
  const orderInput = () => {
    const name = customerName.trim();
    let newCustomer;
    if (!form.customer_id && name) {
      if (name.length < 2)
        throw new Error("Informe o nome completo do novo cliente.");
      if (!validNewCustomerPhone(customerPhone))
        throw new Error(
          "Informe o telefone com DDD para cadastrar o novo cliente.",
        );
      newCustomer = { name, phone: customerPhone.trim() };
    }
    if (!form.customer_id && !name && customerPhone.trim())
      throw new Error("Informe também o nome do cliente.");
    let newVehicle;
    if (!["quote", "awaiting_approval"].includes(form.status) || (!form.vehicle_id && !!lookupPlate)) {
      if (!form.customer_id && !newCustomer)
        throw new Error(
          "Informe ou selecione o cliente para cadastrar o veículo junto com o atendimento.",
        );
      if (!form.vehicle_id) {
        const plate = lookupPlate || form.guest_plate;
        if (
          !/^[A-Z]{3}\d[A-Z0-9]\d{2}$/.test(plate) ||
          String(lookedUp.brand || "").trim().length < 2 ||
          String(lookedUp.model || "").trim().length < 2 ||
          !Number.isInteger(Number(lookedUp.year)) ||
          Number(lookedUp.year) < 1900 ||
          Number(lookedUp.year) > 2100
        )
          throw new Error(
            "Confira a placa, marca, modelo e ano ou selecione um veículo cadastrado.",
          );
        newVehicle = {
          ...fipeFields(lookedUp),
          plate,
          brand: lookedUp.brand,
          model: vehicleDisplayModel(lookedUp).slice(0, 150),
          year: Number(lookedUp.year),
          model_year: Number(lookedUp.model_year) || null,
          fuel: lookedUp.fuel || "",
          color: lookedUp.color || "",
          chassis: lookedUp.chassis || "",
          km: form.km,
          ...(serviceModelTouched ? { service_model_id: serviceModelId || null, service_link_mode: serviceModelId ? "manual" : "none" } : {}),
        };
      }
    }
    return {
      ...form,
      ...prismChange(),
      general_discount: general,
      discount: general + courtesy,
      items: form.items.map((item) => {
        if (item.service_details?.service_type !== "private") return item;
        const { porte_id, commercial_category_id, ...privateItem } = item;
        return { ...privateItem, manual_price: item.price };
      }),
      ...(serviceModelTouched ? { service_model_id: serviceModelId || null, service_link_mode: serviceModelId ? "manual" : "none" } : {}),
      guest_name: form.customer_id || newCustomer ? "" : form.guest_name,
      new_customer: newCustomer,
      new_vehicle: newVehicle,
      status: form.status,
    };
  };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveOrderAndRefresh(
        () => send(
          `/orders${savedId ? `/${savedId}` : ""}`,
          orderInput(),
          savedId ? "PUT" : "POST",
        ),
        refresh,
      );
      setSavedId(result.id);
      notify("Atendimento salvo com sucesso.");
      if (result.refreshed) navigate(`/ordens/${result.id}`, { replace: true });
      else window.location.replace(`/ordens/${result.id}`);
    } catch (e) {
      setError((e as Error).message);
      setTab("details");
    } finally {
      setBusy(false);
    }
  };
  const startCapture = async (source: "sky") => {
    if (!horsePowerExtensionEnabled(session.tenant.id)) return;
    setBusy(true);
    setError("");
    try {
      const result = await saveOrderAndRefresh(
        () => send(
          `/orders${savedId ? `/${savedId}` : ""}`,
          orderInput(),
          savedId ? "PUT" : "POST",
        ),
        refresh,
      );
      setSavedId(result.id);
      const capturePath = `/ordens/${result.id}/editar?capturar=${source}`;
      if (!result.refreshed) window.location.replace(capturePath);
      else if (!order) navigate(capturePath, { replace: true });
      else setCaptureSource(source);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const transition = async () => {
    if (
      !["quote", "awaiting_approval", "cancelled"].includes(confirm) &&
      (!form.customer_id || !form.vehicle_id)
    ) {
      setError(
        "Informe o cliente e o veículo antes de aprovar a OS para execução.",
      );
      setTab("details");
      setConfirm("");
      return;
    }
    if (["quote", "awaiting_approval"].includes(order?.status || "") && !["quote", "awaiting_approval", "cancelled"].includes(confirm) &&
        (!approvalDueOn || approvalDueOn < form.entered_on)) {
      setError("Informe uma previsão de entrega a partir da data de entrada.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (!locked && confirm !== "cancelled")
        await send(
          `/orders/${order!.id}`,
          { ...form, ...prismChange(), status: form.status },
          "PUT",
        );
      const result = await send(`/orders/${order!.id}/status`, {
        status: confirm,
        ...(basicPaidReopen ? { reversal_reason: reversalReason.trim() } : {}),
        ...(["quote", "awaiting_approval"].includes(order!.status) && !["quote", "awaiting_approval", "cancelled"].includes(confirm)
          ? { due_on: approvalDueOn }
          : {}),
      });
      await refresh();
      notify(
        result.warnings?.length
          ? `OS finalizada com aviso: ${result.warnings.join(" ")}`
          : confirm === "completed"
            ? financeEnabled
              ? "OS finalizada. Estoque disponível baixado e contas a receber atualizadas."
              : "OS finalizada. O recebimento pode ser registrado no resumo da OS."
            : "Situação atualizada.",
      );
      setConfirm("");
      setReversalReason("");
      navigate(
        `/ordens/${order!.id}${confirm === "completed" && financeEnabled ? "/receber" : ""}`,
      );
    } catch (e) {
      setError((e as Error).message);
      setConfirm("");
    } finally {
      setBusy(false);
    }
  };
  const next: Record<string, [string, string]> = {
    quote: ["awaiting_approval", "Aguardar Aprovação"],
    awaiting_approval: ["open", "Aprovar OS"],
    open: ["working", "Iniciar execução"],
    working: ["ready", "Marcar como pronta"],
    ready: ["completed", "Finalizar OS"],
  };
  const statusOptions = [
    ["quote", "Orçamento", "Voltar a OS para o status Orçamento."],
    ["awaiting_approval", "Aguardando aprovação", "Veículo na oficina, aguardando autorização do cliente."],
    ["open", "OS aberta", "Deixar a OS aberta, antes do início da execução."],
    ["working", "Em execução", "Retomar ou colocar a OS em execução."],
    ["ready", "Pronta para entrega", "Marcar a OS como pronta para entrega."],
    [
      "completed",
      "Finalizada",
      "Finalizar a OS, baixar estoque e gerar cobrança.",
    ],
    ["cancelled", "Cancelada", "Cancelar o atendimento mantendo o histórico."],
  ] as const;
  return (
    <>
      <div className="no-print">
        <button className="back-link" onClick={() => navigate("/ordens")}>
          <ArrowLeft size={16} />
          Voltar aos atendimentos
        </button>
        <PageHeading
          eyebrow="ATENDIMENTO"
          title={
            order
              ? `Ordem de Serviço #${order.number}`
              : "Nova Ordem de Serviço"
          }
          description={
            order
              ? `${order.customer_name} · ${order.brand} ${order.model} · ${order.plate}${order.roof_prism_number != null ? ` · Prisma ${order.roof_prism_number}` : ""}`
              : "Comece pela pesquisa do cliente ou pela placa. Cliente e placa podem ficar em branco no orçamento."
          }
          actions={
            !locked && (
              <button
                className="button primary"
                disabled={busy}
                onClick={save}
              >
                <Save size={17} />
                {busy ? "Salvando..." : "Salvar atendimento"}
              </button>
            )
          }
        />
      </div>
      <div className="editor-layout no-print">
        <section className="panel editor-main">
          <div className="tabs">
            <button
              className={tab === "details" ? "active" : ""}
              onClick={() => setTab("details")}
            >
              <UserRound size={16} />
              Cliente e veículo
            </button>
            <button
              type="button"
              className={tab === "product" ? "active" : ""}
              aria-pressed={tab === "product"}
              onClick={() => setTab("product")}
            >
              <Package size={16} />
              Produtos<span aria-hidden="true">{form.items.filter((item) => item.kind === "product" && !item.not_approved).length}</span>
            </button>
            <button
              type="button"
              className={tab === "service" ? "active" : ""}
              aria-pressed={tab === "service"}
              onClick={() => {
                setTab("service");
                setPick("");
              }}
            >
              <Wrench size={16} />
              Serviços<span aria-hidden="true">{form.items.filter((item) => item.kind === "service" && !item.not_approved).length}</span>
            </button>
            <button
              className={tab === "notes" ? "active" : ""}
              onClick={() => setTab("notes")}
            >
              Observações
            </button>
          </div>
          <div className="editor-body">
            <fieldset disabled={!!locked || busy}>
              {tab === "details" ? (
                <>
                  {!order && (
                    <Field label="Status inicial da OS" full>
                      <select value={form.status} onChange={(e) => set("status", e.target.value)}>
                        <option value="quote">Orçamento</option>
                      </select>
                    </Field>
                  )}
                  {/* Orçamentos permitem salvar sem cliente ou veículo; vincular permanece opcional até a aprovação. */}
                  <h3 className="form-section-title full"><UserRound size={18} />Cliente e veículo</h3>
                  <div className="form-grid order-identity-grid">
                    <CustomerPicker
                      customers={data.customers}
                      value={customerName}
                      selectedId={form.customer_id}
                      disabled={!!locked}
                      onChange={(name) => {
                        setCustomerName(name);
                        if (form.customer_id) setLookedUp(vehicle || lookedUp);
                        setForm((f) => ({
                          ...f,
                          customer_id: "",
                          vehicle_id: order?.vehicle_id || "",
                          guest_name: name,
                          guest_plate: lookupPlate || f.guest_plate,
                          guest_vehicle: f.guest_vehicle || [lookedUp.brand, lookedUp.model].filter(Boolean).join(" "),
                        }));
                      }}
                      onSelect={(selected) => {
                        const customerSelection = selectOrderCustomer(selected.id, order?.vehicle_id || "");
                        setCustomerName(selected.name);
                        setCustomerPhone(selected.phone || "");
                        setForm((f) => ({
                          ...f,
                          ...customerSelection,
                          guest_name: "",
                          guest_plate: lookupPlate || f.guest_plate,
                          guest_vehicle: f.guest_vehicle || [lookedUp.brand, lookedUp.model].filter(Boolean).join(" "),
                        }));
                      }}
                    />
                    {order?.vehicle_id ? (
                      <Field label="Placa do veículo vinculado">
                        <VehiclePlate value={vehicle?.plate || lookupPlate} />
                      </Field>
                    ) : (
                    <PlateField
                      showFipeSelection={false}
                      value={lookupPlate}
                      disabled={!!locked}
                      onChange={(plate) => {
                        setPlateCandidates([]);
                        setLookupPlate(plate);
                        setLookedUp((current) => ({ ...current, plate }));
                        setError("");
                        setForm((f) => ({ ...f, vehicle_id: "", guest_plate: plate }));
                      }}
                      onFound={(result) => {
                        if (result.selectionOnly) {
                          setLookedUp((current) => ({ ...current, ...fipeFields(result.vehicle) }));
                          return;
                        }
                        setError("");
                        if (result.source === "local" && result.vehicle) {
                          setPlateCandidates([]);
                          setLookedUp(result.vehicle);
                          setServiceModelId(String(result.vehicle.service_model_id || ""));
                          const owner = data.customers.find((c) => c.id === result.vehicle!.customer_id);
                          if (!result.vehicle.active || !owner?.active) {
                            setError("O veículo ou cliente encontrado está inativo. Reative-o no cadastro.");
                            return;
                          }
                          setForm((f) => ({
                            ...f,
                            customer_id: result.vehicle!.customer_id,
                            vehicle_id: result.vehicle!.id,
                            km: result.vehicle!.km,
                            guest_name: "",
                            guest_plate: "",
                            guest_vehicle: "",
                          }));
                          setCustomerName(owner.name);
                          setCustomerPhone(owner.phone || "");
                        } else {
                          if (result.vehicle && lookupWouldReplace(lookedUp, result.vehicle) && !window.confirm("A consulta retornou dados diferentes dos já preenchidos. Aplicar os novos dados?")) return;
                          setPlateCandidates(result.fipe_candidates || []);
                          const description = [result.vehicle?.brand, vehicleDisplayModel(result.vehicle)].filter(Boolean).join(" ");
                          setLookedUp(mergeVehicleLookup(lookedUp, result.vehicle));
                          setForm((f) => ({
                            ...f,
                            vehicle_id: "",
                            guest_plate: result.vehicle?.plate || lookupPlate,
                            guest_vehicle: description || f.guest_vehicle,
                          }));
                        }
                      }}
                    />
                    )}
                    {showCustomerVehicleOptions && (
                      <div className="full">
                      <div className="plate-photo-inline full"><Field label="Pesquisar veículo por placa, modelo ou proprietário" full><input value={vehicleQuery} onChange={e => setVehicleQuery(e.target.value)} placeholder="Placa, modelo ou proprietário..." /></Field><PlatePhotoButton onPlate={setVehicleQuery} /></div>
                      <div className="order-vehicle-cards full" role="group" aria-label="Veículos cadastrados do cliente">
                        {customerVehicles.map((item) => {
                          const selected = form.vehicle_id === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              className={selected ? "order-vehicle-card selected" : "order-vehicle-card"}
                              aria-pressed={selected}
                              onClick={() => {
                                if (order?.vehicle_id && item.id !== form.vehicle_id &&
                                  !window.confirm("Trocar o veículo removerá todos os serviços, peças e produtos desta OS. O histórico de outras OS será preservado. Deseja continuar?")) return;
                                const choice = selectOrderVehicleFromCard(item);
                                setLookupPlate(choice.plate);
                                setLookedUp(item);
                                setForm((f) => ({
                                  ...f,
                                  vehicle_id: choice.vehicle_id,
                                  guest_plate: "",
                                  guest_vehicle: "",
                                  km: choice.km,
                                  ...(order?.vehicle_id && item.id !== f.vehicle_id ? { items: [], discount: 0, confirm_vehicle_change: true } : {}),
                                }));
                                setError("");
                              }}
                            >
                              <VehiclePlate value={item.plate} compact />
                              <strong>{item.brand} {vehicleDisplayModel(item)}</strong>
                              <small>{item.year || "Ano não informado"} · {Number(item.km || 0).toLocaleString("pt-BR")} km</small>
                            </button>
                          );
                        })}
                        {!customerVehicles.length && <p className="muted">Nenhum veículo encontrado para este cliente.</p>}
                      </div></div>
                    )}
                    {showCustomerVehicleOptions && (
                      <button type="button" className="text-button full" onClick={() => setQuickCreate("vehicles")}>
                        <Plus size={14} />
                        + Novo veículo
                      </button>
                    )}
                    {order?.vehicle_id && vehicle && !locked && (
                      <button type="button" className="button full" onClick={() => setEditingLinkedVehicle(true)}>
                        <Pencil size={15} />
                        Editar veículo vinculado
                      </button>
                    )}
                    <VehicleIdentityFields
                      vehicle={vehicle || lookedUp}
                      onChange={setLookedUp}
                      disabled={!!form.vehicle_id || !!locked}
                      required={!['quote', 'awaiting_approval'].includes(form.status) || !!lookupPlate}
                      modelPicker={!form.vehicle_id && !locked ? (
                        <VehicleModelSelection vehicle={lookedUp} required={!['quote', 'awaiting_approval'].includes(form.status) || !!lookupPlate} candidates={plateCandidates} onChange={(next) => {
                          setLookedUp(next);
                          handleServiceModelChange(String(next.service_model_id || ""));
                          setForm((current) => ({
                            ...current,
                            guest_vehicle: !lookupPlate ? vehicleDisplayModel(next) : current.guest_vehicle,
                          }));
                        }} />
                      ) : undefined}
                    />
                    <Field label="Quilometragem">
                      <NumericInput type="number" min="0" value={form.km} onChange={(e) => set("km", Number(e.target.value))} />
                    </Field>
                    {prismSettings.roof_prism_enabled && (
                      <PrismNumberField count={prismSettings.roof_prism_count} value={prismNumber} onChange={setPrismNumber} disabled={busy || !!locked} />
                    )}
                    <Field label={!form.customer_id && customerName.trim() ? "Telefone / WhatsApp *" : "Telefone / WhatsApp"}>
                      <input type="tel" autoComplete="tel" maxLength={60} value={customerPhone} readOnly={!!form.customer_id} required={!form.customer_id && !!customerName.trim()} placeholder="(43) 99999-9999" onChange={(e) => setCustomerPhone(e.target.value)} />
                    </Field>
                    {!form.customer_id && customerName.trim() && <p className="muted full">O cliente será cadastrado ao salvar o atendimento.</p>}
                    <Field label="Data de entrada">
                      <input type="date" value={form.entered_on} onChange={(e) => set("entered_on", e.target.value)} />
                    </Field>
                    {!['quote', 'awaiting_approval'].includes(form.status) && <Field label="Previsão de entrega">
                      <input type="date" value={form.due_on} min={form.entered_on} onChange={(e) => set("due_on", e.target.value)} />
                    </Field>}
                    <Field label="Relato do cliente / problema" full>
                      <textarea rows={4} maxLength={500} placeholder="Descreva o que precisa ser verificado no veículo..." value={form.problem} onChange={(e) => set("problem", e.target.value)} />
                    </Field>
                  </div>
                </>
              ) : tab === "product" || tab === "service" ? (
                <>
                  <h3>
                    {itemKind === "product"
                      ? "Peças e produtos"
                      : "Serviços do atendimento"}
                  </h3>
                  <p className="muted">
                    {itemKind==='product'?'Cadastre produtos, importe pelo site do fornecedor (Sky Peças ou Rolemar) ou reutilize seu catálogo.':'Use o Catálogo Técnico por veículo ou pesquise Serviços Próprios pelo nome, com ou sem veículo.'}
                  </p>
                  {!locked && itemKind === "product" && horsePowerExtensionEnabled(session.tenant.id) && (
                    <button
                      type="button"
                      className="button"
                      disabled={busy}
                      onClick={() => void startCapture("sky")}
                    >
                      <Package size={17} />
                      Adicionar produto Site Fornecedor
                    </button>
                  )}
                  {!locked && itemKind==='service' && <RepairServicePicker key={form.vehicle_id||lookupPlate||'guest'} vehicle={{ ...(vehicle||lookedUp), ...(serviceModelTouched ? { service_link_mode: serviceModelId ? "manual" : "none" } : {}) }} modelId={serviceModelId} onModelChange={handleServiceModelChange} onAdd={item=>setForm(f=>({...f,items:[...f.items,item]}))}/>}
                  {!locked && itemKind==='product' && (
                    <div className="item-picker">
                      <CatalogPicker
                        key={itemKind}
                        kind={itemKind}
                        items={data.catalog.filter(
                          (c) => c.active && c.kind === itemKind,
                        )}
                        value={pick}
                        onChange={setPick}
                      />
                      <button
                        className="button primary"
                        type="button"
                        disabled={!pick}
                        onClick={add}
                      >
                        <Plus size={17} />
                        Adicionar
                      </button>
                    </div>
                  )}
                  {!locked && itemKind==='product' && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => setQuickCreate("catalog")}
                    >
                      + Cadastrar{" "}
                      {itemKind === "product" ? "produto" : "serviço"} sem sair
                    </button>
                  )}
                  {form.items.some((i) => i.kind === itemKind && !i.not_approved) ? (
                    <div className="order-items">
                      {form.items.map(
                        (item, index) =>
                          item.kind === itemKind && !item.not_approved && (
                            <div className="order-item" key={item.id}>
                              <div className="order-item-head">
                                <span className="square-icon">
                                  {item.kind === "service" ? (
                                    <Wrench size={18} />
                                  ) : (
                                    <Package size={18} />
                                  )}
                                </span>
                                <div>
                                  <strong>{item.discounted ? <><s>{item.name}</s> <small>Desconto integral</small></> : item.name}</strong>
                                  <small>
                                    {item.kind === "service"
                                      ? "Serviço"
                                      : "Produto"}
                                    {item.kind === "service" && (item.reference || item.service_details?.reference)
                                      ? ` · ${item.reference || item.service_details?.reference}`
                                      : ""}
                                    {item.duration_seconds
                                      ? ` · ${Math.round(item.duration_seconds / 60)} min`
                                      : ""}
                                  </small>
                                  {admin && item.kind === "product" && (
                                    <small>
                                      Custo neste atendimento:{" "}
                                      {money(item.cost || 0)} por unidade
                                    </small>
                                  )}
                                </div>
                                {admin && !locked && horsePowerExtensionEnabled(session.tenant.id) && (
                                  <SupplierCartButton item={item} />
                                )}
                                {admin &&
                                  !locked &&
                                  item.kind === "product" && (
                                    <button
                                      type="button"
                                      className="button item-edit-catalog"
                                      disabled={
                                        !data.catalog.some(
                                          (c) => c.id === item.catalog_id,
                                        )
                                      }
                                      onClick={() => {
                                        const record = data.catalog.find(
                                          (c) => c.id === item.catalog_id,
                                        );
                                        if (record)
                                          setEditingProduct({
                                            itemId: item.id,
                                            record,
                                          });
                                      }}
                                      aria-label={`Editar cadastro e custo de ${item.name}`}
                                    >
                                      <Pencil size={15} /> Editar cadastro /
                                      custo
                                    </button>
                                  )}
                                {admin && !locked && item.service_details?.service_type === "private" && (
                                  <button type="button" className="button item-edit-catalog"
                                    aria-label={`Editar valores de ${item.name}`}
                                    onClick={() => setEditingService(item)}>
                                    <Pencil size={15} /> Editar valores
                                  </button>
                                )}
                                {!locked && can(session,"orders.discount") && (
                                  <button type="button" className="button item-discount-action" aria-pressed={!!item.discounted}
                                    onClick={() => setDiscountItemId(item.id)}>
                                    {item.discounted ? "Reverter desconto" : "Desconto"}
                                  </button>
                                )}
                                {!locked && can(session, "orders.items") && (
                                  <button type="button" className="button item-discount-action" onClick={() => setApprovalItemId(item.id)}>Não aprovado</button>
                                )}
                                {!locked && (
                                  <button
                                    type="button"
                                    className="icon-button danger"
                                    aria-label={`Remover ${item.name}`}
                                    onClick={() =>
                                      set(
                                        "items",
                                        form.items.filter(
                                          (_, i) => i !== index,
                                        ),
                                      )
                                    }
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                )}
                              </div>
                              <div className={`item-fields ${item.service_details?.service_type === "private" ? "private-service-fields" : ""}`}>
                                <Field label="Quantidade">
                                  <NumericInput
                                    type="number"
                                    min="1"
                                    max="10000"
                                    step="1"
                                    value={item.quantity}
                                    onChange={(e) =>
                                      changeItem(
                                        index,
                                        "quantity",
                                        Number(e.target.value),
                                      )
                                    }
                                  />
                                </Field>
                                <Field label="Valor unitário (R$)">
                                  <NumericInput
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={item.price / 100}
                                    onChange={(e) =>
                                      changeItem(
                                        index,
                                        "price",
                                        Math.round(
                                          Number(e.target.value) * 100,
                                        ),
                                      )
                                    }
                                  />
                                </Field>
                                {item.kind === "service" && (
                                  <Field label="Profissional">
                                    <select
                                      value={item.professional_id || ""}
                                      onChange={(e) =>
                                        changeItem(
                                          index,
                                          "professional_id",
                                          e.target.value,
                                        )
                                      }
                                    >
                                      <option value="">Não atribuído</option>
                                      {data.professionals
                                        .filter(
                                          (p) =>
                                            (p.active&&p.productive!==0) ||
                                            p.id === item.professional_id,
                                        )
                                        .map((p) => (
                                          <option key={p.id} value={p.id}>
                                            {p.name}
                                          </option>
                                        ))}
                                    </select>
                                  </Field>
                                )}
                                {!locked && item.kind==='service' && item.service_details?.service_type !== "private" && (item.repair_service_id||item.workshop_service_id) && <ServiceExecutionFields item={item} onChange={updates=>setForm(f=>({...f,items:f.items.map((row,n)=>n===index?{...row,...updates}:row)}))}/>}
                                <div className="item-total">
                                  <span>Total</span>
                                  <strong>
                                    {item.discounted ? <><s>{money(itemGross(item))}</s> · {money(0)}</> : money(itemGross(item))}
                                  </strong>
                                </div>
                              </div>
                              {admin && item.service_details?.service_type === "private" && <small className="muted private-service-note">Custo neste atendimento: {item.service_details.cost_known === false && item.cost_override === undefined ? "não informado" : money(item.cost_override ?? item.cost ?? 0)} por unidade.{item.partner_name && ` · Parceiro: ${item.partner_name}`}</small>}
                            </div>
                          ),
                      )}
                    </div>
                  ) : (
                    <Empty
                      title="Monte seu atendimento"
                      description="Selecione acima os produtos e serviços necessários."
                    />
                  )}
                </>
              ) : (
                <>
                  <h3>Observações do atendimento</h3>
                  {rejectedItems.length > 0 && (
                    <div className="info-box">
                      <strong>Itens não aprovados pelo cliente</strong>
                      {rejectedItems.map(item => <div className="work-order-line" key={item.id}>
                        <span>{item.quantity}× {item.name}</span>
                        {!locked && can(session, "orders.items") && <button type="button" className="button" onClick={() => setApprovalItemId(item.id)}>Reverter</button>}
                      </div>)}
                      <p>Total não aprovado: <strong>{money(rejectedItems.reduce((sum, item) => sum + itemGross(item), 0))}</strong></p>
                    </div>
                  )}
                  <Field label="Informações adicionais">
                    <textarea
                      rows={8}
                      maxLength={4000}
                      value={form.notes}
                      onChange={(e) => set("notes", e.target.value)}
                      placeholder="Informações para a equipe e para a impressão da OS..."
                    />
                  </Field>
                  <div className="info-box">
                    As observações serão incluídas na impressão do atendimento.
                  </div>
                </>
              )}
            </fieldset>
            {error && (
              <div role="alert" className="error-box">
                {error}
              </div>
            )}
          </div>
        </section>
        <aside className="panel order-summary">
          <div className="summary-heading">
            <h2>Resumo do atendimento</h2>
            <Badge status={form.status} />
          </div>
          <div className="summary-values">
            <div>
              <span>Produtos</span>
              <strong>{money(products)}</strong>
            </div>
            <div>
              <span>Serviços</span>
              <strong>{money(services)}</strong>
            </div>
            <div>
              <span>Subtotal</span>
              <strong>{money(subtotal)}</strong>
            </div>
            <Field label="Tipo de desconto">
              <select
                disabled={!!locked}
                value={discountMode}
                onChange={(e) => {
                  const mode = e.target.value as "money" | "percent";
                  if (mode === "percent")
                    setDiscountPercent(
                      chargeableSubtotal > 0
                        ? Number(((general / chargeableSubtotal) * 100).toFixed(2))
                        : 0,
                    );
                  setDiscountMode(mode);
                }}
              >
                <option value="money">Em dinheiro (R$)</option>
                <option value="percent">Percentual (%)</option>
              </select>
            </Field>
            <Field
              label={
                discountMode === "percent" ? "Desconto (%)" : "Desconto (R$)"
              }
            >
              <NumericInput
                disabled={!!locked}
                type="number"
                min="0"
                max={discountMode === "percent" ? 100 : chargeableSubtotal / 100}
                step={discountMode === "percent" ? "0.01" : "0.01"}
                value={
                  discountMode === "percent"
                    ? discountPercent
                    : form.discount / 100
                }
                onChange={(e) => {
                  const value = Math.max(0, Number(e.target.value));
                  if (discountMode === "percent")
                    setDiscountPercent(Math.min(100, value));
                  else
                    set(
                      "discount",
                      Math.min(chargeableSubtotal, Math.round(value * 100)),
                    );
                }}
              />
            </Field>
            {courtesy > 0 && <div><span>Desconto nos itens</span><strong>{money(courtesy)}</strong></div>}
            {general + courtesy > 0 && (
              <small className="muted">
                Desconto total: {money(general + courtesy)}
              </small>
            )}
          </div>
          <div className="summary-total">
            <span>Total do atendimento</span>
            <strong>{money(total)}</strong>
          </div>
          <p className="summary-note">
            {["quote", "awaiting_approval"].includes(form.status)
              ? "No status Orçamento, a OS não movimenta estoque nem gera cobrança."
              : financeEnabled
                ? "Ao finalizar, as peças são baixadas do estoque e o valor é lançado em contas a receber."
                : "Ao finalizar, as peças são baixadas e o recebimento pode ser registrado na própria OS."}
          </p>
          {order && admin && (
            <button
              className="button full-width"
              disabled={busy}
              onClick={() => setStatusPicker(true)}
            >
              Alterar status
            </button>
          )}
          {order && next[order.status] && (
            <button
              className="button primary full-width"
              disabled={busy}
              onClick={() => setConfirm(next[order.status][0])}
            >
              <Check size={17} />
              {next[order.status][1]}
            </button>
          )}
          {order && order.status === "completed" && financeEnabled && (
            <button
              className="button full-width"
              onClick={() => navigate("/financeiro")}
            >
              Ver contas a receber
              <ArrowUpRightIcon />
            </button>
          )}
          {order && !locked && (
            <button
              className="text-button danger cancel-order"
              onClick={() => setConfirm("cancelled")}
            >
              Cancelar atendimento
            </button>
          )}
          {!order && (
            <div className="info-box">
              Salve o atendimento para avançar sua situação.
            </div>
          )}
        </aside>
      </div>
      {captureSource && savedId && horsePowerExtensionEnabled(session.tenant.id) && (
        <CapturePanel
          orderId={savedId}
          source={captureSource}
          onClose={async (items, committed) => {
            setForm((f) => ({ ...f, items }));
            await refresh();
            setCaptureSource(null);
            navigate(editorLocation.pathname, { replace: true });
            notify(
              committed
                ? "Captura concluída. Itens adicionados ao atendimento."
                : "Captura descartada. Nenhum item em espera foi adicionado.",
            );
          }}
        />
      )}
      {editingService && (
        <ServiceValuesModal
          item={editingService}
          onClose={() => setEditingService(null)}
          onApply={(price, costOverride) => {
            setForm((current) => ({
              ...current,
              items: current.items.map((item) => item.id === editingService.id
                ? { ...item, price, manual_price: price, ...(costOverride === undefined ? {} : { cost_override: costOverride }) }
                : item),
            }));
            setEditingService(null);
          }}
        />
      )}
      {editingProduct && (
        <RegisterModal
          key={editingProduct.itemId}
          kind="catalog"
          record={editingProduct.record}
          onClose={() => setEditingProduct(null)}
          additionalFields={
            <div className="info-box">
              Ao salvar este formulário, o cadastro será atualizado e a
              descrição, o custo com frete e o preço de venda serão aplicados a
              este item. Salve o atendimento para gravar essas alterações na OS
              ou no orçamento.
            </div>
          }
          onSaved={(_, values) => {
            setForm((f) => ({
              ...f,
              items: f.items.map((item) =>
                item.id === editingProduct.itemId
                  ? {
                      ...item,
                      name: values.name,
                      price: values.price,
                      cost: values.cost,
                      cost_override: values.cost,
                      refresh_catalog: true,
                    }
                  : item,
              ),
            }));
            notify(
              "Produto atualizado neste atendimento. Salve o atendimento para gravar descrição, custo e preço.",
            );
          }}
        />
      )}
      {quickCreate && (
        <RegisterModal
          kind={quickCreate}
          record={null}
          initial={
            quickCreate === "vehicles"
              ? { ...(form.vehicle_id ? {} : lookedUp), customer_id: form.customer_id }
              : quickCreate === "catalog"
                ? { kind: "product" }
                : undefined
          }
          onClose={() => setQuickCreate(null)}
          onSaved={(recordId, values) => {
            if (quickCreate === "catalog") {
              setForm((f) => ({
                ...f,
                items: [
                  ...f.items,
                  {
                    id: crypto.randomUUID(),
                    catalog_id: recordId,
                    kind: values.kind,
                    name: values.name,
                    price: values.price,
                    cost: values.cost,
                    quantity: 1,
                    professional_id: "",
                  },
                ],
              }));
            } else if (quickCreate === "vehicles") {
              if (order?.vehicle_id && recordId !== order.vehicle_id &&
                !window.confirm("Trocar o veículo removerá todos os serviços, peças e produtos desta OS. Deseja continuar?")) return;
              setLookupPlate(String(values.plate || ""));
              setLookedUp({ ...values, id: recordId });
              setForm((current) => ({ ...current, vehicle_id: recordId, guest_plate: "", guest_vehicle: "", km: Number(values.km || current.km),
                ...(order?.vehicle_id && recordId !== order.vehicle_id ? { items: [], discount: 0, confirm_vehicle_change: true } : {}) }));
            }
          }}
        />
      )}
      {editingLinkedVehicle && vehicle && order?.vehicle_id && (
        <RegisterModal
          kind="vehicles"
          record={vehicle}
          onClose={() => setEditingLinkedVehicle(false)}
          onSaved={(recordId, values) => {
            setLookedUp({ ...vehicle, ...values, id: recordId });
            setLookupPlate(String(values.plate || ""));
            setServiceModelId(String(values.service_model_id || ""));
            setServiceModelTouched(false);
            const ownerId = String(values.customer_id || vehicle.customer_id);
            const owner = data.customers.find((item) => item.id === ownerId);
            setForm((current) => ({
              ...current,
              customer_id: ownerId,
              vehicle_id: order.vehicle_id,
              guest_name: "",
              guest_plate: "",
              guest_vehicle: "",
            }));
            if (owner) {
              setCustomerName(owner.name);
              setCustomerPhone(owner.phone || "");
            }
          }}
        />
      )}
      {approvalItem && (
        <Modal title={approvalItem.not_approved ? "Reverter não aprovação" : "Item não aprovado"} description={approvalItem.not_approved ? "O item voltará à lista do atendimento." : "O item será registrado nas observações e retirado dos valores do atendimento."} onClose={() => setApprovalItemId(null)}>
          <div className="modal-body"><p>{approvalItem.name} · {money(itemGross(approvalItem))}</p></div>
          <div className="modal-footer">
            <button className="button" onClick={() => setApprovalItemId(null)}>Cancelar</button>
            <button className="button primary" onClick={() => {
              setForm(current => ({ ...current, items: current.items.map(item => item.id === approvalItemId ? { ...item, not_approved: item.not_approved ? 0 : 1 } : item) }));
              setTab(approvalItem.not_approved ? approvalItem.kind : "notes");
              setApprovalItemId(null);
            }}>{approvalItem.not_approved ? "Reverter" : "Confirmar"}</button>
          </div>
        </Modal>
      )}
      {discountItem && (
        <Modal title={discountItem.discounted ? "Reverter desconto integral" : "Conceder desconto integral"} description={discountItem.discounted ? "O valor integral deste item voltará ao atendimento." : "O item permanecerá na OS e seu valor integral será incluído nos descontos."} onClose={() => setDiscountItemId(null)}>
          <div className="modal-body">
            <p>{discountItem.name} · {money(itemGross(discountItem))}</p>
          </div>
            <div className="modal-footer">
              <button className="button" onClick={() => setDiscountItemId(null)}>Cancelar</button>
              <button className="button primary" onClick={() => {
                setForm(current => ({ ...current, items: current.items.map(item => item.id === discountItemId ? { ...item, discounted: item.discounted ? 0 : 1 } : item) }));
                setDiscountItemId(null);
              }}>{discountItem.discounted ? "Reverter desconto" : "Confirmar desconto"}</button>
            </div>
        </Modal>
      )}
      {statusPicker && order && (
        <Modal
          title="Alterar status do atendimento"
          description="Como administrador, você pode avançar ou voltar o atendimento. Ao reabrir uma OS finalizada, estoque e cobrança aberta são desfeitos automaticamente."
          onClose={() => setStatusPicker(false)}
        >
          <div className="modal-body status-choice-list">
            {statusOptions
              .filter(([value]) => value !== order.status &&
                (value !== "awaiting_approval" || order.status === "quote") &&
                (order.status !== "awaiting_approval" || ["quote", "open", "cancelled"].includes(value)))
              .map(([value, label, description]) => (
                <button
                  type="button"
                  className="status-choice"
                  key={value}
                  onClick={() => {
                    setStatusPicker(false);
                    setReversalReason("");
                    setConfirm(value);
                  }}
                >
                  <strong>{label}</strong>
                  <small>{description}</small>
                </button>
              ))}
          </div>
        </Modal>
      )}
      {confirm && (
        <Modal
          title={`Alterar status para ${statusLabel[confirm] || confirm}?`}
          description={
            order!.status === "completed" && confirm !== "completed"
              ? basicPaidReopen
                ? "O recebimento será estornado com registro do motivo e compensação no caixa. As peças voltarão ao estoque e a OS poderá ser editada. Uma devolução real ao cliente, quando necessária, deve ser feita separadamente."
                : "A finalização será desfeita: as peças baixadas voltarão ao estoque e a cobrança ainda não recebida será removida. Se já houver pagamento confirmado, a reabertura será bloqueada."
              : confirm === "completed"
                ? financeEnabled
                  ? "Esta ação baixa os produtos do estoque, gera a cobrança e bloqueia a edição até que a OS seja reaberta."
                  : "Esta ação finaliza a OS e baixa os produtos do estoque. O recebimento pode ser registrado depois, na própria OS."
                : confirm === "quote"
                  ? "A OS voltará ao status Orçamento e poderá ser editada normalmente."
                  : confirm === "cancelled"
                    ? "O atendimento será preservado no histórico como cancelado e poderá ser reaberto pelo administrador."
                    : "Os dados atuais serão salvos e o atendimento seguirá para a situação escolhida."
          }
          onClose={() => !busy && setConfirm("")}
        >
          {["quote", "awaiting_approval"].includes(order?.status || "") && !["quote", "awaiting_approval", "cancelled"].includes(confirm) && (
            <div className="modal-body">
              <Field label="Previsão de entrega">
                <input type="date" min={form.entered_on} value={approvalDueOn} onChange={(event) => setApprovalDueOn(event.target.value)} />
              </Field>
            </div>
          )}
          {basicPaidReopen && (
            <div className="modal-body">
              <Field label="Motivo do estorno">
                <textarea value={reversalReason} maxLength={500} onChange={(event) => setReversalReason(event.target.value)} placeholder="Explique por que o recebimento precisa ser estornado" />
              </Field>
              <p className="muted">Mínimo de 10 caracteres. O recebimento anterior ficará registrado na auditoria.</p>
            </div>
          )}
          <div className="modal-footer">
            <button
              className="button"
              onClick={() => setConfirm("")}
              disabled={busy}
            >
              Voltar
            </button>
            <button
              className="button primary"
              onClick={transition}
              disabled={busy || (basicPaidReopen && reversalReason.trim().length < 10) || (["quote", "awaiting_approval"].includes(order?.status || "") && !["quote", "awaiting_approval", "cancelled"].includes(confirm) && (!approvalDueOn || approvalDueOn < form.entered_on))}
            >
              {busy ? "Processando..." : basicPaidReopen ? "Estornar e reabrir" : "Confirmar"}
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
function ArrowUpRightIcon() {
  return <ArrowRight size={16} />;
}

function ServiceValuesModal({ item, onClose, onApply }: {
  item: Entity;
  onClose: () => void;
  onApply: (price: number, costOverride?: number) => void;
}) {
  const [price, setPrice] = useState(item.price / 100);
  const [cost, setCost] = useState((item.cost_override ?? item.cost ?? 0) / 100);
  const [costEdited, setCostEdited] = useState(false);

  return (
    <Modal title={`Editar valores de ${item.name}`}
      description="Os valores unitários serão gravados neste item ao salvar o atendimento."
      onClose={onClose}>
      <form className="modal-body form-grid" onSubmit={(event) => {
        event.preventDefault();
        onApply(Math.round(price * 100), costEdited ? Math.round(cost * 100) : undefined);
      }}>
        <Field label="Custo de terceiros (R$)">
          <NumericInput min="0" max="1000000" step="0.01" required value={cost} onChange={(event) => {
            setCost(Number(event.target.value));
            setCostEdited(true);
          }} />
        </Field>
        <Field label="Preço de venda (R$)">
          <NumericInput min="0" max="1000000" step="0.01" required value={price}
            onChange={(event) => setPrice(Number(event.target.value))} />
        </Field>
        <div className="modal-actions">
          <button type="button" className="button" onClick={onClose}>Cancelar</button>
          <button type="submit" className="button primary">Aplicar valores</button>
        </div>
      </form>
    </Modal>
  );
}
