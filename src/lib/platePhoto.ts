import type { Worker } from "tesseract.js";

const platePattern = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/;
const letterCorrections: Record<string, string> = { "0": "O", "1": "I", "2": "Z", "5": "S", "6": "G", "8": "B" };
const numberCorrections: Record<string, string> = { O: "0", Q: "0", I: "1", L: "1", Z: "2", S: "5", G: "6", B: "8" };

export function normalizePhotoPlate(value: string) {
  return value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 7);
}

export function isPhotoPlate(value: string) {
  return platePattern.test(value);
}

export function plateCandidates(text: string): string[] {
  const exact = new Set<string>();
  const corrected = new Set<string>();
  const lines = text.toUpperCase().split(/\r?\n/);
  const candidates = lines.flatMap(line =>
    Array.from(line.matchAll(/(?<![A-Z0-9])(?=((?:[A-Z0-9][ \t-]*){6}[A-Z0-9])(?![A-Z0-9]))/g), match =>
      match[1].replace(/[ \t-]/g, "")),
  );
  // Motorcycle plates can put the first three and last four characters on separate lines.
  for (let index = 0; index + 1 < lines.length; index++) {
    const top = lines[index].trim();
    const bottom = lines[index + 1].trim();
    if (/^[A-Z0-9]{3}$/.test(top) && /^[A-Z0-9]{4}$/.test(bottom)) candidates.push(top + bottom);
  }
  for (const raw of candidates) {
    if (isPhotoPlate(raw)) { exact.add(raw); continue; }
    const adjusted = Array.from(raw, (character, index) => {
      if (index < 3) return letterCorrections[character] || character;
      if (index === 4) return character;
      return numberCorrections[character] || character;
    }).join("");
    const changes = Array.from(raw).filter((character, index) => character !== adjusted[index]).length;
    if (changes === 1 && isPhotoPlate(adjusted)) corrected.add(adjusted);
  }
  return Array.from(new Set([...exact, ...corrected])).slice(0, 6);
}

async function prepareImage(file: File, signal: AbortSignal) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    signal.throwIfAborted();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Não foi possível preparar a imagem.");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function recognizePlatePhoto(file: File, signal: AbortSignal, onProgress: (message: string) => void) {
  const canvas = await prepareImage(file, signal);
  const { createWorker, OEM, PSM } = await import("tesseract.js");
  signal.throwIfAborted();
  const assets = new URL("/assets/plate-ocr-v7/", window.location.origin).href;
  let worker: Worker | undefined;
  let rejectFailure!: (reason: unknown) => void;
  const failure = new Promise<never>((_, reject) => { rejectFailure = reject; });
  const stop = () => rejectFailure(signal.reason || new DOMException("Cancelado", "AbortError"));
  signal.addEventListener("abort", stop, { once: true });
  const timeout = window.setTimeout(() => rejectFailure(new Error("Tempo de leitura esgotado.")), 60000);
  const initializing = createWorker("eng", OEM.LSTM_ONLY, {
    workerPath: assets + "worker.js",
    workerBlobURL: false,
    corePath: assets,
    langPath: assets,
    cachePath: "osdrive-plate-ocr-v7",
    logger: ({ status, progress }) => {
      if (!signal.aborted) onProgress(status === "recognizing text" ? `Lendo placa… ${Math.round(progress * 100)}%` : "Preparando leitor de placas…");
    },
    errorHandler: (error) => rejectFailure(new Error(String(error))),
  });
  try {
    worker = await Promise.race([initializing, failure]);
    const settings = {
      tessedit_char_whitelist: "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789- ",
      tessedit_pageseg_mode: PSM.SINGLE_LINE,
    };
    await Promise.race([worker.setParameters(settings), failure]);
    const first = await Promise.race([worker.recognize(canvas), failure]);
    const firstCandidates = plateCandidates(first.data.text);
    if (firstCandidates.length > 0) return firstCandidates;
    await Promise.race([worker.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT }), failure]);
    const second = await Promise.race([worker.recognize(canvas), failure]);
    return plateCandidates(second.data.text);
  } finally {
    window.clearTimeout(timeout);
    signal.removeEventListener("abort", stop);
    if (worker) await worker.terminate();
    else void initializing.then(instance => instance.terminate()).catch(() => {});
  }
}
