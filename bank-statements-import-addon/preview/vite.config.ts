import { createReadStream, existsSync, readdirSync } from "node:fs";
import { basename, extname, join } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The app's built stylesheet and fonts, from a Wealthfolio checkout next to this
// repository (run its web build first) or from WEALTHFOLIO_DIST.
function appStyles(): Plugin {
  const dist = process.env.WEALTHFOLIO_DIST ?? new URL("../../../wealthfolio/dist", import.meta.url).pathname;
  const assets = join(dist, "assets");
  const css = existsSync(assets) ? readdirSync(assets).find((f) => /^main-.*\.css$/.test(f)) : undefined;
  return {
    name: "wealthfolio-app-styles",
    configureServer(server) {
      server.middlewares.use("/assets", (req, res, next) => {
        const file = join(assets, basename((req.url ?? "").split("?")[0]));
        if (!css || !existsSync(file) || !extname(file)) return next();
        const types: Record<string, string> = { ".css": "text/css", ".woff2": "font/woff2", ".woff": "font/woff" };
        res.setHeader("Content-Type", types[extname(file)] ?? "application/octet-stream");
        createReadStream(file).pipe(res);
      });
    },
    transformIndexHtml: () =>
      css ? [{ tag: "link", attrs: { rel: "stylesheet", href: `/assets/${css}` }, injectTo: "head" }] : [],
  };
}

export default defineConfig({
  root: new URL(".", import.meta.url).pathname,
  plugins: [react(), appStyles()],
  server: { host: "127.0.0.1", port: 4320, strictPort: true, fs: { allow: [".."] } },
});
