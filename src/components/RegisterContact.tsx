import { MessageCircle } from "lucide-react";
import { customerPhoneDigits } from "../../shared/customerIdentity";

export function RegisterContact({ phone, name }: { phone?: string; name: string }) {
  const number = customerPhoneDigits((phone || "").split("/")[0]);
  const canOpenWhatsapp = /^\d{10,11}$/.test(number);
  return (
    <div className="register-contact">
      <span>{phone?.trim() || "—"}</span>
      {canOpenWhatsapp && (
        <a className="button small" href={`https://wa.me/55${number}`}
          target="_blank" rel="noopener noreferrer" aria-label={`Abrir WhatsApp de ${name}`}>
          <MessageCircle size={15} aria-hidden="true" /> WhatsApp
        </a>
      )}
    </div>
  );
}
