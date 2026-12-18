import { useState } from "react";
import { api } from "../lib/api";
import { money, type Entity } from "../lib/types";
import { Modal } from "./ui";
export function ReceiptReversalHistory({ orderId }: { orderId: string }) {
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<Entity[]>([]),
    [error, setError] = useState(""),
    [loading, setLoading] = useState(false);
  return (
    <>
      <button
        className="button"
        onClick={async () => {
          setOpen(true);
          setLoading(true);
          setError("");
          try {
            setRows(
              (
                await api<{ history: Entity[] }>(
                  `/orders/${orderId}/receipt-reversals`,
                )
              ).history,
            );
          } catch (e) {
            setError((e as Error).message);
          } finally {
            setLoading(false);
          }
        }}
      >
        Histórico de estornos
      </button>
      {open && (
        <Modal title="Histórico de estornos" onClose={() => setOpen(false)}>
          <div className="modal-body">
            {loading && <p>Carregando histórico…</p>}
            {error && <p role="alert">{error}</p>}
            {!loading && !error && !rows.length && (
              <p>Nenhum estorno registrado.</p>
            )}
            {rows.map((row) => (
              <section key={row.id} className="receipt-section">
                <p>
                  <strong>{row.user_name}</strong> ·{" "}
                  {new Date(/[Zz]$|[+-]\d{2}:\d{2}$/.test(row.created_at) ? row.created_at : row.created_at.replace(" ","T")+"Z").toLocaleString("pt-BR", {timeZone:"America/Sao_Paulo"})}
                </p>
                <p>{row.reason}</p>
                <p>
                  {(row.methods as string[]).join(" + ")} · Recebimento
                  estornado: <strong>{money(row.gross)}</strong>
                </p>
              </section>
            ))}
          </div>
        </Modal>
      )}
    </>
  );
}
