import react from "@vitejs/plugin-react";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { gzipSync } from "node:zlib";
import { defineConfig, type Plugin } from "vite";

// Provided by the sandbox at runtime, so not bundled.
const hostProvidedDependencies = [
  "@tanstack/react-query",
  "@wealthfolio/addon-sdk",
  "@wealthfolio/ui",
  "react",
  "react-dom",
  "react-dom/client",
  "react/jsx-dev-runtime",
  "react/jsx-runtime",
];

const require = createRequire(import.meta.url);

// The sandbox cannot fetch anything and Wealthfolio reads an add-on's files as
// text, so the OCR engine and its English model travel inside the script.
function ocrAssets(): Plugin {
  const id = "virtual:ocr-assets";
  const engineDir = dirname(require.resolve("tesseract-wasm"));
  const modelDir = dirname(require.resolve("@tesseract.js-data/eng/package.json"));
  return {
    name: "ocr-assets",
    enforce: "pre",
    resolveId: (source) => (source === id ? `\0${id}` : undefined),
    load(loaded) {
      if (loaded !== `\0${id}`) return undefined;
      const engine = gzipSync(readFileSync(join(engineDir, "tesseract-core.wasm")), { level: 9 });
      const model = readFileSync(join(modelDir, "4.0.0_best_int/eng.traineddata.gz"));
      return `export const engine = "${engine.toString("base64")}";\nexport const model = "${model.toString("base64")}";`;
    },
    // The library's own file lookups would make Vite inline a second, unused copy.
    transform(code, file) {
      if (!file.includes("tesseract-wasm/dist/lib.js")) return undefined;
      return code.replace(/new URL\(("[^"]*"),\s*import\.meta\.url\)/g, "$1");
    },
  };
}

export default defineConfig({
  plugins: [ocrAssets(), react()],
  define: { "process.env.NODE_ENV": JSON.stringify("production") },
  build: {
    target: ["chrome107", "edge107", "firefox113", "safari16.4"],
    lib: { entry: "src/addon.tsx", formats: ["es"], fileName: () => "addon.js" },
    outDir: "dist",
    minify: true,
    sourcemap: false,
    rollupOptions: { external: hostProvidedDependencies },
  },
});
