import { horsePowerExtensionEnabled } from "../../shared/horsePowerExtension.js";
import { categoryKey, productLabel } from "../../shared/productIdentity.js";
import { randomBytes, randomUUID } from "node:crypto";
import { z } from "zod";
import { type DB, transaction } from "../db/database.js";
import { digest, type Context } from "../auth/session.js";
import { requireAdmin } from "./payments.js";
import { audit, hydrateOrderItem, id, invalidateOrderShares, scoped } from "./workshop.js";
import { workshopPrice } from "./partsPricing.js";
import { allocateFreight } from "../../shared/freight.js";
const txt = z.string().trim().max(300).default("");
const extensionTenantAllowed = (tenantId: string) =>
  horsePowerExtensionEnabled(tenantId) ||
  (process.env.GITHUB_ACTIONS === "true" && tenantId === "local-a");
export const captureSchema = z
  .object({
    capture_id: z.string().uuid(),
    source: z.enum(["sky", "rolemar"]),
    name: z.string().trim().min(3).max(300),
    code: txt,
    brand: txt,
    department: txt.optional(),
    application: txt.optional(),
    quantity: z.number().int().min(1).max(1000).default(1),
    cost: z.number().int().min(0).max(100000000).default(0),
    price: z.number().int().min(0).max(100000000).default(0),
    vehicle: z
      .object({ plate: txt, make: txt, model: txt, year: txt, engine: txt })
      .default({ plate: "", make: "", model: "", year: "", engine: "" }),
  })
  .superRefine((v, ctx) => {
    if ((!v.code || !v.cost))
      ctx.addIssue({
        code: "custom",
        message: "Confira o código e o custo da peça.",
      });
  });
export { legacyPrice as suggestedPrice } from "./partsPricing.js";

async function activeCaptureSession(db: DB, token: string) {
  if (!/^[a-f0-9]{64}$/.test(token))
    throw Object.assign(
      new Error("Conecte a extensão novamente no orçamento."),
      { status: 401 },
    );
  const capture = await db
    .prepare(
      "SELECT * FROM capture_sessions WHERE token_hash=? AND expires_at>?",
    )
    .get(digest(token), Date.now());
  if (!capture)
    throw Object.assign(
      new Error("Conexão expirada. Abra o orçamento e conecte novamente."),
      { status: 401 },
    );
  if (!extensionTenantAllowed(String(capture.tenant_id)))
    throw Object.assign(new Error("Extensão disponível somente para a Horse Power."), { status: 403 });
  // The extension request has no workshop cookie. First resolve its narrowly
  // scoped capture token, then establish the tenant/user context before reading
  // sessions and memberships protected by RLS.
  await db.setRequestIdentity?.(String(capture.tenant_id), String(capture.user_id));
  const session = await db
    .prepare(
      "SELECT token_hash FROM sessions WHERE token_hash=? AND user_id=? AND tenant_id=? AND expires_at>?",
    )
    .get(capture.session_hash, capture.user_id, capture.tenant_id, Date.now());
  const membership = await db
    .prepare(
      "SELECT role FROM memberships WHERE user_id=? AND tenant_id=?",
    )
    .get(capture.user_id, capture.tenant_id);
  if (!session || membership?.role !== "owner")
    throw Object.assign(
      new Error("Conexão expirada. Abra o orçamento e conecte novamente."),
      { status: 401 },
    );
  const accessState = await db.getTenantAccessState?.(String(capture.tenant_id)) || "legacy";
  if (["pending_verification", "read_only", "blocked", "archived"].includes(accessState))
    throw Object.assign(new Error("A oficina não permite operações pela extensão no estado atual."), { status: 403 });
  const modules = await db.getTenantModuleAccess?.(String(capture.tenant_id));
  const requiredModules = capture.catalog_target ? ["inventory","catalog"] : ["orders"];
  if (requiredModules.some((module) => modules?.[module] === false))
    throw Object.assign(new Error("Esta funcionalidade não está habilitada para a oficina."), { status: 403 });
  return capture;
}

async function redistributeCaptureFreight(
  db: DB,
  ctx: Context,
  session: Record<string, any>,
) {
  const batchId = String(session.batch_id || "");
  const freightTotal = Number(session.freight_total || 0);
  if (!batchId) return { freight_total: freightTotal, item_count: 0 };

  const targetId = String(session.order_id || session.catalog_target || "");
  const targetColumn = session.order_id ? "order_id" : "catalog_target";
  const captures = await db
    .prepare(
      `SELECT * FROM external_captures
       WHERE tenant_id=? AND batch_id=? AND source IN ('sky','rolemar') AND ${targetColumn}=?
       ORDER BY created_at,id`,
    )
    .all(ctx.tenantId, batchId, targetId);
  if (!captures.length)
    return { freight_total: freightTotal, item_count: 0 };

  const rows = captures.map((capture) => {
    const quantity = Math.max(1, Number(capture.source_quantity || 1));
    const basis = BigInt(Number(capture.source_cost)) * BigInt(quantity);
    return { capture, quantity, basis, share: 0, remainder: 0n };
  });
  const totalBasis = rows.reduce((sum, row) => sum + row.basis, 0n);
  if (totalBasis <= 0n)
    return { freight_total: freightTotal, item_count: rows.length };

  const allocated = allocateFreight(rows.map(row => ({
    id: String(row.capture.id), cost: Number(row.capture.source_cost), quantity: row.quantity,
  })), freightTotal);
  rows.forEach((row,index) => { row.share = allocated[index].freight_total; });

  const before = session.order_id ? await db.prepare("SELECT COALESCE(SUM(CASE WHEN discounted=1 AND not_approved=0 THEN price*quantity ELSE 0 END),0) courtesy FROM order_items WHERE tenant_id=? AND order_id=?").get(ctx.tenantId, session.order_id) : undefined;
  for (const row of rows) {
    const sourceCost = Number(row.capture.source_cost);
    const freightUnit = Math.round(row.share / row.quantity);
    const landedCost = sourceCost + freightUnit;
    if (landedCost > 100000000)
      throw new Error("Custo com frete acima do limite.");
    const price = await workshopPrice(db, ctx.tenantId, landedCost);
    await db
      .prepare(
        "UPDATE external_captures SET freight_total=?,source_price=? WHERE tenant_id=? AND id=?",
      )
      .run(row.share, price, ctx.tenantId, row.capture.id);
    if (row.capture.item_id || !session.order_id) {
      await db
        .prepare(
          "UPDATE catalog SET cost=?,price=?,cost_known=1,freight_unit=? WHERE tenant_id=? AND id=?",
        )
        .run(
          landedCost,
          price,
          freightUnit,
          ctx.tenantId,
          row.capture.catalog_id,
        );
    }
    if (row.capture.item_id)
      await db
        .prepare(
          "UPDATE order_items SET cost=?,price=? WHERE tenant_id=? AND id=?",
        )
        .run(landedCost, price, ctx.tenantId, row.capture.item_id);
  }

  if (session.order_id) {
    const order = await scoped(db, "orders", ctx.tenantId, session.order_id);
    const subtotal = Number(
      (
        await db
          .prepare(
            "SELECT COALESCE(SUM(CASE WHEN not_approved=0 THEN price*quantity ELSE 0 END),0) subtotal FROM order_items WHERE tenant_id=? AND order_id=?",
          )
          .get(ctx.tenantId, session.order_id)
      )?.subtotal || 0,
    );
    const after = await db.prepare("SELECT COALESCE(SUM(CASE WHEN discounted=1 AND not_approved=0 THEN price*quantity ELSE 0 END),0) courtesy FROM order_items WHERE tenant_id=? AND order_id=?").get(ctx.tenantId, session.order_id);
    const courtesy = Number(after?.courtesy || 0);
    const discount = courtesy + Math.min(subtotal - courtesy, Math.max(0, Number(order.discount || 0) - Number(before?.courtesy || 0)));
    await db
      .prepare("UPDATE orders SET total=?,discount=? WHERE tenant_id=? AND id=?")
      .run(
        subtotal - discount, discount,
        ctx.tenantId,
        session.order_id,
      );
  }
  return { freight_total: freightTotal, item_count: rows.length };
}

export async function updateCaptureFreight(
  db: DB,
  token: string,
  freightTotal: number,
) {
  freightTotal = z.number().int().min(0).max(100000000).parse(freightTotal);
  return transaction(db, async () => {
    const s = await activeCaptureSession(db, token);
    const ctx: Context = {
      tenantId: String(s.tenant_id),
      userId: String(s.user_id),
      role: "owner",
    };
    await db
      .prepare(
        "UPDATE capture_sessions SET freight_total=? WHERE token_hash=? AND tenant_id=?",
      )
      .run(freightTotal, s.token_hash, ctx.tenantId);
    return redistributeCaptureFreight(db, ctx, {
      ...s,
      freight_total: freightTotal,
    });
  });
}

export async function beginCapture(
  db: DB,
  ctx: Context,
  orderId: string,
  sessionToken: string,
  freightTotal = 0,
  batchId: string = randomUUID(),
) {
  requireAdmin(ctx);
  if (!extensionTenantAllowed(ctx.tenantId))
    throw Object.assign(new Error("Extensão disponível somente para a Horse Power."), { status: 403 });
  freightTotal = z.number().int().min(0).max(100000000).parse(freightTotal);
  return transaction(db, async () => {
    const order = await scoped(db, "orders", ctx.tenantId, orderId);
    if (["completed", "cancelled"].includes(order.status))
      throw new Error(
        "A captura está disponível em orçamentos e OS em andamento.",
      );
    const vehicle = order.vehicle_id
      ? await scoped(db, "vehicles", ctx.tenantId, order.vehicle_id)
      : null;
    const plate = String(vehicle?.plate || order?.guest_plate || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
    batchId = z.string().uuid().parse(batchId);
    const token = randomBytes(32).toString("hex");
    await db
      .prepare(
        "DELETE FROM capture_sessions WHERE tenant_id=? AND (order_id=? OR expires_at<?)",
      )
      .run(ctx.tenantId, orderId, Date.now());
    await db
      .prepare(
        "INSERT INTO capture_sessions(token_hash,tenant_id,user_id,session_hash,order_id,expires_at,freight_unit,batch_id,freight_total) VALUES(?,?,?,?,?,?,0,?,?)",
      )
      .run(
        digest(token),
        ctx.tenantId,
        ctx.userId,
        digest(sessionToken),
        orderId,
        Date.now() + 1800000,
        batchId,
        freightTotal,
      );
    return {
      token,
      destination: "order",
      label: `OS #${order.number}`,
      number: order.number,
      plate: /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(plate) ? plate : "",
      batch_id: batchId,
      freight_total: freightTotal,
      expires_minutes: 30,
    };
  });
}
async function orderCaptureSession(db: DB, ctx: Context, orderId: string) {
  const session = await db
    .prepare(
      "SELECT * FROM capture_sessions WHERE tenant_id=? AND order_id=? ORDER BY expires_at DESC LIMIT 1",
    )
    .get(ctx.tenantId, orderId);
  if (!session)
    throw new Error("Abra a captura novamente antes de alterar os itens.");
  return session;
}

export async function captureState(db: DB, ctx: Context, orderId: string) {
  requireAdmin(ctx);
  const order = await scoped(db, "orders", ctx.tenantId, orderId);
  const items = await db
    .prepare(
      "SELECT i.*,e.duration_seconds,e.source capture_source,e.vehicle_label,e.freight_total capture_freight_total FROM order_items i LEFT JOIN external_captures e ON e.item_id=i.id AND e.tenant_id=i.tenant_id WHERE i.tenant_id=? AND i.order_id=?",
    )
    .all(ctx.tenantId, orderId);
  const session = await db
    .prepare(
      "SELECT * FROM capture_sessions WHERE tenant_id=? AND order_id=? ORDER BY expires_at DESC LIMIT 1",
    )
    .get(ctx.tenantId, orderId);
  const stagedItems = session?.batch_id
    ? await db
        .prepare(
          `SELECT e.id,e.catalog_id,c.kind,c.name,c.brand,c.manufacturer_code,c.application,c.usage_vehicles,c.category,e.source_quantity quantity,e.source_price price,
             CASE
               WHEN e.source IN ('sky','rolemar') THEN e.source_cost + CAST(ROUND(e.freight_total * 1.0 / e.source_quantity) AS INTEGER)
               ELSE c.cost
             END cost,
             e.source capture_source,1 capture_staged,e.id capture_receipt,
             e.freight_total capture_freight_total,e.duration_seconds
           FROM external_captures e
           JOIN catalog c ON c.id=e.catalog_id AND c.tenant_id=e.tenant_id
           WHERE e.tenant_id=? AND e.order_id=? AND e.batch_id=? AND e.item_id IS NULL
           ORDER BY e.created_at,e.id`,
        )
        .all(ctx.tenantId, orderId, session.batch_id)
    : [];
  return {
    items: items.map(hydrateOrderItem),
    staged_items: stagedItems,
    total: order.total,
    freight_total: Number(session?.freight_total ?? 0),
  };
}

export async function updateStagedCaptureItem(
  db: DB,
  ctx: Context,
  orderId: string,
  captureId: string,
  input: unknown,
) {
  requireAdmin(ctx);
  const v = z
    .object({
      quantity: z.number().int().min(0).max(1000).optional(),
      remove: z.boolean().optional(),
    })
    .parse(input);
  return transaction(db, async () => {
    await scoped(db, "orders", ctx.tenantId, orderId);
    const session = await orderCaptureSession(db, ctx, orderId);
    const capture = await db
      .prepare(
        "SELECT * FROM external_captures WHERE tenant_id=? AND order_id=? AND id=? AND batch_id=? AND item_id IS NULL",
      )
      .get(ctx.tenantId, orderId, captureId, session.batch_id);
    if (!capture) return captureState(db, ctx, orderId);

    if (v.remove || (["sky", "rolemar"].includes(capture.source) && v.quantity === 0)) {
      await db
        .prepare(
          "DELETE FROM external_captures WHERE tenant_id=? AND order_id=? AND id=? AND batch_id=? AND item_id IS NULL",
        )
        .run(ctx.tenantId, orderId, captureId, session.batch_id);
    } else {
      if (!["sky", "rolemar"].includes(capture.source))
        throw new Error("Esta captura antiga só pode ser removida.");
      if (v.quantity === undefined)
        throw new Error("Informe a quantidade da peça.");
      await db
        .prepare(
          "UPDATE external_captures SET source_quantity=? WHERE tenant_id=? AND order_id=? AND id=? AND batch_id=? AND item_id IS NULL",
        )
        .run(v.quantity, ctx.tenantId, orderId, captureId, session.batch_id);
    }

    await redistributeCaptureFreight(db, ctx, session);
    return captureState(db, ctx, orderId);
  });
}

export async function discardCapture(db: DB, ctx: Context, orderId: string) {
  requireAdmin(ctx);
  return transaction(db, async () => {
    await scoped(db, "orders", ctx.tenantId, orderId);
    const session = await db
      .prepare(
        "SELECT * FROM capture_sessions WHERE tenant_id=? AND order_id=? ORDER BY expires_at DESC LIMIT 1",
      )
      .get(ctx.tenantId, orderId);
    if (session?.batch_id) {
      await db
        .prepare(
          "DELETE FROM external_captures WHERE tenant_id=? AND order_id=? AND batch_id=? AND item_id IS NULL",
        )
        .run(ctx.tenantId, orderId, session.batch_id);
    }
    await db
      .prepare("DELETE FROM capture_sessions WHERE tenant_id=? AND order_id=?")
      .run(ctx.tenantId, orderId);
    return captureState(db, ctx, orderId);
  });
}

// Old imports can have different catalog IDs for the same manufacturer code.
const compatibleCaptureProduct = `
  c.manufacturer_code <> '' AND UPPER(REPLACE(c.manufacturer_code, ' ', '')) = ?
  AND (TRIM(COALESCE(c.brand, '')) = '' OR ? = '' OR UPPER(TRIM(c.brand)) = ?)
`;

const manufacturerCodeKey = (code: string) => code.replace(/\s+/g, "").toUpperCase();

function existingOrderProduct(
  db: DB,
  tenantId: string,
  orderId: string,
  catalogId: string,
  code: string,
  brand: string,
) {
  const brandKey = brand.trim().toUpperCase();
  return db.prepare(
    `SELECT i.id AS item_id,i.catalog_id
     FROM order_items i
     LEFT JOIN catalog c ON c.tenant_id=i.tenant_id AND c.id=i.catalog_id
     WHERE i.tenant_id=? AND i.order_id=? AND i.kind='product'
       AND (i.catalog_id=? OR (${compatibleCaptureProduct}))
     ORDER BY CASE
       WHEN ? <> '' AND UPPER(TRIM(c.brand)) = ? THEN 0
       WHEN i.catalog_id = ? THEN 1
       ELSE 2
     END, i.id
     LIMIT 1`,
  ).get(tenantId, orderId, catalogId, manufacturerCodeKey(code), brandKey, brandKey, brandKey, brandKey, catalogId);
}

export async function finishCapture(db: DB, ctx: Context, orderId: string) {
  requireAdmin(ctx);
  return transaction(db, async () => {
    const order = await scoped(db, "orders", ctx.tenantId, orderId);
    const session = await db
      .prepare(
        "SELECT * FROM capture_sessions WHERE tenant_id=? AND order_id=? ORDER BY expires_at DESC LIMIT 1",
      )
      .get(ctx.tenantId, orderId);
    if (session?.batch_id) {
      const staged = await db
        .prepare(
          `SELECT e.*,c.kind,c.name,c.brand,c.manufacturer_code,c.cost catalog_cost
           FROM external_captures e
           JOIN catalog c ON c.id=e.catalog_id AND c.tenant_id=e.tenant_id
           WHERE e.tenant_id=? AND e.order_id=? AND e.batch_id=? AND e.item_id IS NULL
           ORDER BY e.created_at,e.id`,
        )
        .all(ctx.tenantId, orderId, session.batch_id);
      const count = await db
        .prepare(
          "SELECT COUNT(*) n FROM order_items WHERE tenant_id=? AND order_id=?",
        )
        .get(ctx.tenantId, orderId);
      if (Number(count?.n) + staged.length > 200)
        throw new Error("O orçamento atingiu o limite de 200 itens.");
      let discardedDuplicate = false;
      for (const capture of staged) {
        if (capture.kind === "product" && await existingOrderProduct(
          db, ctx.tenantId, orderId, capture.catalog_id,
          String(capture.manufacturer_code || ""), String(capture.brand || ""),
        )) {
          await db.prepare("DELETE FROM external_captures WHERE tenant_id=? AND order_id=? AND id=? AND item_id IS NULL")
            .run(ctx.tenantId, orderId, capture.id);
          discardedDuplicate = true;
          continue;
        }
        const quantity =
          ["sky", "rolemar"].includes(capture.source)
            ? Math.max(1, Number(capture.source_quantity || 1))
            : 1;
        const freightUnit =
          ["sky", "rolemar"].includes(capture.source)
            ? Math.round(Number(capture.freight_total || 0) / quantity)
            : 0;
        const landedCost =
          ["sky", "rolemar"].includes(capture.source)
            ? Number(capture.source_cost) + freightUnit
            : Number(capture.catalog_cost || 0);
        const price = Number(capture.source_price);
        if (["sky", "rolemar"].includes(capture.source))
          await db
            .prepare(
              "UPDATE catalog SET cost=?,price=?,cost_known=1,freight_unit=? WHERE tenant_id=? AND id=?",
            )
            .run(
              landedCost,
              price,
              freightUnit,
              ctx.tenantId,
              capture.catalog_id,
            );
        const itemId = id();
        await db
          .prepare(
            "INSERT INTO order_items(id,tenant_id,order_id,catalog_id,professional_id,kind,name,quantity,price,cost) VALUES(?,?,?,?,NULL,?,?,?,?,?)",
          )
          .run(
            itemId,
            ctx.tenantId,
            orderId,
            capture.catalog_id,
            capture.kind,
            capture.kind === "product" ? productLabel(capture) : capture.name,
            quantity,
            price,
            landedCost,
          );
        await db
          .prepare(
            "UPDATE external_captures SET item_id=? WHERE tenant_id=? AND id=?",
          )
          .run(itemId, ctx.tenantId, capture.id);
      }
      if (discardedDuplicate) await redistributeCaptureFreight(db, ctx, session);
      const subtotal = Number(
        (
          await db
            .prepare(
              "SELECT COALESCE(SUM(CASE WHEN not_approved=0 THEN price*quantity ELSE 0 END),0) subtotal FROM order_items WHERE tenant_id=? AND order_id=?",
            )
            .get(ctx.tenantId, orderId)
        )?.subtotal || 0,
      );
      await db
        .prepare("UPDATE orders SET total=? WHERE tenant_id=? AND id=?")
        .run(
          Math.max(0, subtotal - Number(order.discount || 0)),
          ctx.tenantId,
          orderId,
        );
      if (staged.length)
        await invalidateOrderShares(db, ctx, orderId, true);
    }
    await db
      .prepare("DELETE FROM capture_sessions WHERE tenant_id=? AND order_id=?")
      .run(ctx.tenantId, orderId);
    return captureState(db, ctx, orderId);
  });
}
export async function importCapture(db: DB, token: string, input: unknown) {
  const v = captureSchema.parse(input);
  return transaction(db, async () => {
    const s = await activeCaptureSession(db, token);
    const ctx: Context = {
      tenantId: String(s.tenant_id),
      userId: String(s.user_id),
      role: "owner",
    };
    const order = s.order_id
      ? await scoped(db, "orders", ctx.tenantId, s.order_id)
      : null;
    if (!order && !s.catalog_target)
      throw new Error("Destino da captura inválido.");
    const labelText = order
      ? `OS #${order.number}`
      : "Catálogo";
    if (order && ["completed", "cancelled"].includes(order.status))
      throw new Error("Este atendimento não aceita mais capturas.");
    const hash = digest(JSON.stringify(v));
    const prior = await db
      .prepare(
        "SELECT * FROM external_captures WHERE tenant_id=? AND capture_id=?",
      )
      .get(ctx.tenantId, v.capture_id);
    if (prior) {
      if (
        prior.order_id !== (order?.id ?? null) ||
        prior.catalog_target !== (s.catalog_target ?? null) ||
        prior.payload_hash !== hash
      )
        throw new Error("Identificação de captura já utilizada.");
      return {
        ok: true,
        duplicate: true,
        number: order?.number,
        label: labelText,
      };
    }
    const vehicle = order?.vehicle_id
      ? await scoped(db, "vehicles", ctx.tenantId, order.vehicle_id)
      : null;
    const plateKey = (x: string) => x.toUpperCase().replace(/[^A-Z0-9]/g, "");
    const targetPlate = plateKey(vehicle?.plate || order?.guest_plate || "");
    if (
      v.vehicle.plate &&
      targetPlate &&
      plateKey(v.vehicle.plate) !== targetPlate
    )
      throw new Error(
        "A placa capturada pertence a outro veículo. Confira o orçamento de destino.",
      );
    const key = `${v.code.toUpperCase()}|${v.brand.toUpperCase()}`;
    if (!key) throw new Error("Identificação do item inválida.");
    const lookupCatalog = async (externalKey: string) => {
      const linked = await db
        .prepare(
          "SELECT catalog_id FROM external_catalog_links WHERE tenant_id=? AND source=? AND external_key=?",
        )
        .get(ctx.tenantId, v.source, externalKey);
      if (!linked) return undefined;
      let product = await scoped(db, "catalog", ctx.tenantId, linked.catalog_id);
      if (product?.merged_into)
        product = await scoped(db, "catalog", ctx.tenantId, product.merged_into);
      return product?.archived_at ? undefined : product;
    };
    let catalog = await lookupCatalog(key);
    const existingItem = order
      ? await existingOrderProduct(db, ctx.tenantId, order.id, catalog?.id ?? "", v.code, v.brand)
      : undefined;
    if (existingItem?.catalog_id) {
      catalog = await scoped(db, "catalog", ctx.tenantId, existingItem.catalog_id);
      if (catalog?.merged_into) {
        catalog = await scoped(db, "catalog", ctx.tenantId, catalog.merged_into);
      }
    }
    if (!catalog && v.source === "sky" && v.code && v.brand) {
      // Older Sky captures recorded the same supplier code without a brand.
      const legacy = await lookupCatalog(v.code.toUpperCase() + "|");
      const legacyBrand = String(legacy?.brand ?? "").trim().toUpperCase();
      if (legacy && (!legacyBrand || legacyBrand === v.brand.toUpperCase())) {
        catalog = legacy;
      }
    }
    if (!catalog && v.code) {
      const code = v.code.replace(/\s+/g, "").toUpperCase();
      const brand = v.brand.toUpperCase();
      const candidates = await db.prepare(
        "SELECT * FROM catalog WHERE tenant_id=? AND kind='product' AND archived_at IS NULL AND (merged_into IS NULL OR merged_into='') AND UPPER(REPLACE(manufacturer_code, ' ', ''))=?",
      ).all(ctx.tenantId, code);
      const exact = brand ? candidates.filter(product => String(product.brand || "").trim().toUpperCase() === brand) : candidates;
      const unspecified = candidates.filter(product => !String(product.brand || "").trim());
      const matches = exact.length ? exact : unspecified;
      if (matches.length > 1)
        throw new Error("Há mais de um cadastro possível para esse código de fabricante. Confira os produtos antes de importar.");
      catalog = matches[0];
    }
    if (catalog && !catalog.active)
      throw new Error(
        "Este item está inativo no catálogo. Reative-o antes de importar.",
      );
    const landedCost = v.cost;
    if (landedCost > 100000000)
      throw new Error("Custo com frete acima do limite.");
    const price = await workshopPrice(db, ctx.tenantId, landedCost);
    if (!catalog) {
      const catalogId = id();
      await db
        .prepare(
          "INSERT INTO catalog(id,tenant_id,kind,name,sku,category,cost,price,stock,minimum_stock,cost_known,stock_verified) VALUES(?,?,?,?,?,?,?,?,0,0,?,0)",
        )
        .run(
          catalogId,
          ctx.tenantId,
          "product",
          v.name,
          `EXT-${catalogId.slice(0, 12)}`,
          "",
          landedCost,
          price,
          1,
        );
      catalog = await scoped(db, "catalog", ctx.tenantId, catalogId);
    }
    const contextVehicle = vehicle
      ? [vehicle.brand, vehicle.model, vehicle.year].filter(Boolean).join(" · ")
      : String(order?.guest_vehicle || "");
    const usage = [...new Set([
      ...String(catalog.usage_vehicles || "").split("\n").filter(Boolean),
      ...(contextVehicle ? [contextVehicle] : []),
    ])].slice(-20).join("\n");
    await db.prepare(
      "UPDATE catalog SET name=?,brand=CASE WHEN ?<>'' THEN ? ELSE brand END,manufacturer_code=CASE WHEN ?<>'' THEN ? ELSE manufacturer_code END,application=CASE WHEN ?<>'' THEN ? ELSE application END,usage_vehicles=? WHERE tenant_id=? AND id=?",
    ).run(v.name, v.brand, v.brand, v.code, v.code, v.application || "", v.application || "", usage, ctx.tenantId, catalog.id);
    if (v.department) {
      const categories = await db.prepare("SELECT * FROM product_categories WHERE tenant_id=? AND active=1").all(ctx.tenantId);
      const matches = categories.filter(category => categoryKey(category.name) === categoryKey(v.department!));
      if (matches.length === 1)
        await db.prepare("UPDATE catalog SET category=? WHERE tenant_id=? AND id=? AND category_confirmed=0")
          .run(matches[0].name, ctx.tenantId, catalog.id);
    }
    catalog = await scoped(db, "catalog", ctx.tenantId, catalog.id);
    if (["sky", "rolemar"].includes(v.source) && !order) {
      await db
        .prepare(
          "UPDATE catalog SET cost=?,price=?,cost_known=1,freight_unit=? WHERE tenant_id=? AND id=?",
        )
        .run(landedCost, price, 0, ctx.tenantId, catalog.id);
      catalog = { ...catalog, cost: landedCost, price };
    }
    if (order && existingItem) {
      const updatedCost = landedCost + Number(catalog.freight_unit || 0);
      if (updatedCost > 100000000) throw new Error("Custo com frete acima do limite.");
      await db.prepare("UPDATE catalog SET cost=?,price=?,cost_known=1 WHERE tenant_id=? AND id=?")
        .run(updatedCost, await workshopPrice(db, ctx.tenantId, updatedCost), ctx.tenantId, catalog.id);
      await db.prepare(
        "INSERT INTO external_catalog_links(tenant_id,source,external_key,catalog_id) VALUES(?,?,?,?) ON CONFLICT(tenant_id,source,external_key) DO NOTHING",
      ).run(ctx.tenantId, v.source, key, catalog.id);
      await audit(db, ctx, "extension.catalog_refreshed", order.id);
      return {
        ok: true,
        duplicate: false,
        updated_existing: true,
        number: order.number,
        label: "cadastro atualizado na " + labelText + ". Quantidade mantida.",
        name: catalog.name,
      };
    }
    await db
      .prepare(
        "INSERT INTO external_catalog_links(tenant_id,source,external_key,catalog_id) VALUES(?,?,?,?) ON CONFLICT(tenant_id,source,external_key) DO UPDATE SET catalog_id=excluded.catalog_id",
      )
      .run(ctx.tenantId, v.source, key, catalog.id);
    // A repeated click never increments quantities silently. Order captures stay staged
    // until the user explicitly concludes the capture.
    let itemId: string | null = null;
    if (order) {
      const brandKey = v.brand.toUpperCase();
      const same = await db
        .prepare(
          `SELECT e.id,e.item_id,e.source FROM external_captures e
           LEFT JOIN catalog c ON c.tenant_id=e.tenant_id AND c.id=e.catalog_id
           WHERE e.tenant_id=? AND e.order_id=? AND (e.catalog_id=? OR (e.source=? AND e.external_key=?) OR (${compatibleCaptureProduct}))
             AND ((e.item_id IS NULL AND e.batch_id=?) OR EXISTS (
               SELECT 1 FROM order_items i
               WHERE i.tenant_id=e.tenant_id AND i.order_id=e.order_id AND i.id=e.item_id
             ))`,
        )
        .get(ctx.tenantId, order.id, catalog.id, v.source, key, manufacturerCodeKey(v.code), brandKey, brandKey, s.batch_id ?? "");
      if (same) {
        if (!same.item_id && same.source === v.source) {
          await db.prepare("UPDATE external_captures SET source_cost=? WHERE tenant_id=? AND id=?")
            .run(v.cost, ctx.tenantId, same.id);
          await redistributeCaptureFreight(db, ctx, s);
        }
        const updatedCost = landedCost + Number(catalog.freight_unit || 0);
        if (updatedCost > 100000000) throw new Error("Custo com frete acima do limite.");
        await db.prepare("UPDATE catalog SET cost=?,price=?,cost_known=1 WHERE tenant_id=? AND id=?")
          .run(updatedCost, await workshopPrice(db, ctx.tenantId, updatedCost), ctx.tenantId, catalog.id);
        return {
          ok: true,
          duplicate: true,
          number: order?.number,
          label: labelText,
        };
      }
      const count = await db
        .prepare(
          "SELECT COUNT(*) n FROM order_items WHERE tenant_id=? AND order_id=?",
        )
        .get(ctx.tenantId, order.id);
      const stagedCount = Number(
        (
          await db
            .prepare(
              "SELECT COUNT(*) n FROM external_captures WHERE tenant_id=? AND order_id=? AND batch_id=? AND item_id IS NULL",
            )
            .get(ctx.tenantId, order.id, s.batch_id ?? "")
        )?.n || 0,
      );
      if (Number(count?.n) + stagedCount >= 200)
        throw new Error("O orçamento atingiu o limite de 200 itens.");
      // Order captures remain staged until "Concluir captura".
      itemId = null;
    }
    const label = [
      v.vehicle.make,
      v.vehicle.model,
      v.vehicle.year,
      v.vehicle.engine,
    ]
      .filter(Boolean)
      .join(" · ");
    await db
      .prepare(
        "INSERT INTO external_captures(id,tenant_id,capture_id,order_id,item_id,catalog_id,source,external_key,payload_hash,duration_seconds,source_cost,source_price,vehicle_label,catalog_target,batch_id,source_quantity,freight_total) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
      )
      .run(
        id(),
        ctx.tenantId,
        v.capture_id,
        order?.id ?? null,
        itemId,
        catalog.id,
        v.source,
        key,
        hash,
        null,
        v.cost,
        price,
        label,
        s.catalog_target ?? null,
        s.batch_id ?? null,
        v.quantity,
        0,
      );
    await redistributeCaptureFreight(db, ctx, s);
    await audit(db, ctx, "extension.imported", order?.id || s.catalog_target);
    return {
      ok: true,
      duplicate: false,
      number: order?.number,
      label: labelText,
      name: catalog.name,
    };
  });
}

export async function beginCatalogCapture(
  db: DB,
  ctx: Context,
  target: string,
  sessionToken: string,
  freightTotal = 0,
  batchId: string = randomUUID(),
) {
  requireAdmin(ctx);
  if (!extensionTenantAllowed(ctx.tenantId))
    throw Object.assign(new Error("Extensão disponível somente para a Horse Power."), { status: 403 });
  freightTotal = z.number().int().min(0).max(100000000).parse(freightTotal);
  z.string().uuid().parse(target);
  batchId = z.string().uuid().parse(batchId);
  return transaction(db, async () => {
    await db
      .prepare(
        "DELETE FROM capture_sessions WHERE tenant_id=? AND catalog_target=?",
      )
      .run(ctx.tenantId, target);
    const token = randomBytes(32).toString("hex");
    await db
      .prepare(
        "INSERT INTO capture_sessions(token_hash,tenant_id,user_id,session_hash,order_id,catalog_target,expires_at,freight_unit,batch_id,freight_total) VALUES(?,?,?,?,NULL,?,?,0,?,?)",
      )
      .run(
        digest(token),
        ctx.tenantId,
        ctx.userId,
        digest(sessionToken),
        target,
        Date.now() + 1800000,
        batchId,
        freightTotal,
      );
    return {
      token,
      number: 0,
      orderId: target,
      destination: "catalog",
      label: "Catálogo",
      plate: "",
      batch_id: batchId,
      freight_total: freightTotal,
      expires_minutes: 30,
    };
  });
}
export async function catalogCaptureState(
  db: DB,
  ctx: Context,
  target: string,
  finish = false,
) {
  requireAdmin(ctx);
  z.string().uuid().parse(target);
  return transaction(db, async () => {
    const session = await db
      .prepare(
        "SELECT freight_total FROM capture_sessions WHERE tenant_id=? AND catalog_target=? ORDER BY expires_at DESC LIMIT 1",
      )
      .get(ctx.tenantId, target);
    if (finish)
      await db
        .prepare(
          "DELETE FROM capture_sessions WHERE tenant_id=? AND catalog_target=?",
        )
        .run(ctx.tenantId, target);
    const items = await db
      .prepare(
        "SELECT c.*,e.id capture_receipt,e.source capture_source,e.duration_seconds,1 quantity FROM external_captures e JOIN catalog c ON c.id=e.catalog_id AND c.tenant_id=e.tenant_id WHERE e.tenant_id=? AND e.catalog_target=? AND c.archived_at IS NULL ORDER BY e.created_at DESC",
      )
      .all(ctx.tenantId, target);
    return {
      items: [...new Map(items.map((i) => [i.id, i])).values()],
      freight_total: Number(session?.freight_total ?? 0),
    };
  });
}

export async function discardExtensionCapture(db: DB, token: string) {
  return transaction(db, async () => {
    const session = await activeCaptureSession(db, token);
    if (session.order_id) {
      await discardCapture(db, { tenantId: session.tenant_id, userId: session.user_id, role: "owner" }, session.order_id);
    } else {
      await db.prepare("DELETE FROM capture_sessions WHERE token_hash=?").run(digest(token));
    }
    return { ok: true };
  });
}
