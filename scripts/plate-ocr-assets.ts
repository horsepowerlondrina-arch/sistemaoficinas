import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Plugin } from "vite";

const resolve = createRequire(import.meta.url).resolve;
const prefix = "/assets/plate-ocr-v7/";
const workerPolicy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'";
const files = {
  "worker.js": resolve("tesseract.js/dist/worker.min.js"),
  "tesseract-core-lstm.wasm.js": resolve("tesseract.js-core/tesseract-core-lstm.wasm.js"),
  "tesseract-core-simd-lstm.wasm.js": resolve("tesseract.js-core/tesseract-core-simd-lstm.wasm.js"),
  "tesseract-core-relaxedsimd-lstm.wasm.js": resolve("tesseract.js-core/tesseract-core-relaxedsimd-lstm.wasm.js"),
  "eng.traineddata.gz": resolve("@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz"),
  "worker.LICENSE.txt": resolve("tesseract.js/dist/worker.min.js.LICENSE.txt"),
  "core.LICENSE.txt": resolve("tesseract.js-core/LICENSE"),
};

export function plateOcrAssets(): Plugin {
  return {
    name: "plate-ocr-local-assets",
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split("?")[0] || "";
        if (!path.startsWith(prefix)) return next();
        const name = path.slice(prefix.length);
        const file = Object.prototype.hasOwnProperty.call(files, name) ? files[name as keyof typeof files] : undefined;
        if (!file || !["GET", "HEAD"].includes(req.method || "")) {
          res.statusCode = 404;
          res.end();
          return;
        }
        if (name === "worker.js") res.setHeader("Content-Security-Policy", workerPolicy);
        res.setHeader("Content-Type", name.endsWith(".js") ? "text/javascript; charset=utf-8" : name.endsWith(".gz") ? "application/gzip" : "text/plain; charset=utf-8");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.end(req.method === "HEAD" ? undefined : readFileSync(file));
      });
    },
    generateBundle() {
      for (const [name, path] of Object.entries(files)) {
        this.emitFile({ type: "asset", fileName: prefix.slice(1) + name, source: readFileSync(path) });
      }
    },
  };
}
