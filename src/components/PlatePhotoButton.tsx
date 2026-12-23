import { Camera, ImagePlus, LoaderCircle } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Field, Modal, SearchBox } from "./ui";
import { isPhotoPlate, normalizePhotoPlate, recognizePlatePhoto } from "../lib/platePhoto";

export function PlatePhotoButton({ onPlate, disabled = false }: { onPlate: (plate: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="button plate-photo-trigger" aria-label="Ler placa por foto" disabled={disabled}
      onClick={() => setOpen(true)}>
      <Camera size={19} aria-hidden="true" /> Foto
    </button>
    {open && !disabled && <PlatePhotoDialog onClose={() => setOpen(false)} onConfirm={plate => {
      onPlate(plate);
      setOpen(false);
    }} />}
  </>;
}

function PlatePhotoDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (plate: string) => void }) {
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const job = useRef<AbortController | null>(null);
  const previewUrl = useRef("");
  const [preview, setPreview] = useState("");
  const [plate, setPlate] = useState("");
  const [candidates, setCandidates] = useState<string[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => () => {
    job.current?.abort();
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
  }, []);

  const readPhoto = async (file?: File) => {
    if (!file) return;
    job.current?.abort();
    job.current = null;
    if (previewUrl.current) URL.revokeObjectURL(previewUrl.current);
    previewUrl.current = "";
    setPreview("");
    setPlate("");
    setCandidates([]);
    setError("");
    setStatus("");
    setBusy(false);
    if ((file.type && !file.type.startsWith("image/")) || file.size > 20 * 1024 * 1024) {
      setError("Escolha uma imagem de até 20 MB.");
      return;
    }
    const controller = new AbortController();
    job.current = controller;
    previewUrl.current = URL.createObjectURL(file);
    setPreview(previewUrl.current);
    setBusy(true);
    setStatus("Preparando leitor de placas…");
    try {
      const results = await recognizePlatePhoto(file, controller.signal, message => {
        if (!controller.signal.aborted) setStatus(message);
      });
      if (controller.signal.aborted) return;
      setCandidates(results);
      setPlate(results.length === 1 ? results[0] : "");
      setStatus(results.length ? "Confira a placa antes de usar." : "");
      if (!results.length) setError("Placa não identificada. Aproxime a câmera, evite reflexos ou digite a placa abaixo.");
    } catch {
      if (!controller.signal.aborted) setError("Não foi possível ler a foto. Tente outra imagem ou digite a placa.");
    } finally {
      if (!controller.signal.aborted) {
        setBusy(false);
        setStatus(current => current === "Confira a placa antes de usar." ? current : "");
      }
    }
  };

  return <Modal title="Identificar placa por foto" description="Enquadre a placa inteira, com boa iluminação. A leitura é feita neste dispositivo." onClose={onClose}>
    <div className="modal-body plate-photo-modal">
      <div className="plate-photo-actions">
        <input ref={camera} type="file" accept="image/*" capture="environment" aria-label="Arquivo da câmera para leitura de placa" hidden onChange={event => {
          void readPhoto(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
        <input ref={gallery} type="file" accept="image/*" aria-label="Imagem da placa para leitura" hidden onChange={event => {
          void readPhoto(event.currentTarget.files?.[0]);
          event.currentTarget.value = "";
        }} />
        <button type="button" className="button primary" onClick={() => camera.current?.click()}><Camera size={18} /> Tirar foto</button>
        <button type="button" className="button" onClick={() => gallery.current?.click()}><ImagePlus size={18} /> Escolher imagem</button>
      </div>
      {preview && <img className="plate-photo-preview" src={preview} alt="Foto selecionada da placa" />}
      {status && <p className="plate-photo-status" role="status">{busy && <LoaderCircle className="spin" size={17} aria-hidden="true" />} {status}</p>}
      {error && <p role="alert" className="muted">{error}</p>}
      {candidates.length > 1 && <div className="plate-photo-actions" role="group" aria-label="Placas identificadas">
        {candidates.map(candidate => <button type="button" className="button" key={candidate}
          aria-pressed={plate === candidate} onClick={() => setPlate(candidate)}>{candidate}</button>)}
      </div>}
      <Field label="Placa identificada">
        <input value={plate} placeholder="ABC1D23" maxLength={8} autoComplete="off" autoCapitalize="characters"
          disabled={busy} onChange={event => setPlate(normalizePhotoPlate(event.target.value))} />
      </Field>
      <small className="muted">A foto é descartada ao fechar. Confirme os sete caracteres antes de continuar.</small>
    </div>
    <div className="modal-actions">
      <button type="button" className="button" onClick={onClose}>Cancelar</button>
      <button type="button" className="button primary" disabled={busy || !isPhotoPlate(plate)} onClick={() => onConfirm(plate)}>Usar placa</button>
    </div>
  </Modal>;
}

export function PlateSearchBox({ value, onChange, placeholder }: { value: string; onChange: (value: string) => void; placeholder: string }) {
  return <div className="plate-photo-search">
    <SearchBox value={value} onChange={onChange} placeholder={placeholder} />
    <PlatePhotoButton onPlate={onChange} />
  </div>;
}
