import { createReadStream, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

// The development home node (core stage.ts); ZIRMA_PORT for another one.
const home = `http://127.0.0.1:${process.env.ZIRMA_PORT ?? 7491}`;
const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

/** What PDF.js reads only when a PDF needs it (pages/note/pdfPages.ts draws a note's PDFs with it): the character maps
 * of Chinese, Japanese and Korean fonts a PDF names without carrying them, the standard fonts (the Foxit ones; the
 * Liberation fonts beside them are under the GPL and are left out: a PDF that wants Helvetica gets the system's), and
 * the decoders for scanned pages (JBIG2, CCITT, JPEG 2000), as plain JavaScript because the page's
 * Content-Security-Policy runs no WebAssembly. They are files of `pdfjs-dist`, put beside the interface under a folder named with its version, with
 * their licences. `pdfjs-dist` is needed only here, to build: nothing of it is installed with the app. */
function pdfjsFiles(): Plugin {
  const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json"));
  const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version: string };
  const base = `assets/pdfjs-${version}`;
  const all = (folder: string, wanted: RegExp) => readdirSync(join(root, folder)).filter((name) => wanted.test(name)).map((name) => `${folder}/${name}`);
  const files = [...all("cmaps", /\.bcmap$|^LICENSE$/), ...all("standard_fonts", /\.pfb$|^LICENSE_FOXIT$/), ...all("wasm", /_nowasm_fallback\.js$|^LICENSE_(JBIG2|OPENJPEG|PDFJS_JBIG2|PDFJS_OPENJPEG)$/)];
  return {
    name: "zirma:pdfjs-files",
    // `vite dev` hands them out from the package itself.
    configureServer(server) {
      server.middlewares.use(`/${base}`, (request, response, next) => {
        const name = decodeURIComponent((request.url ?? "").split("?")[0]!.replace(/^\/+/, ""));
        if (!files.includes(name)) return next();
        if (name.endsWith(".js")) response.setHeader("Content-Type", "text/javascript");
        createReadStream(join(root, name)).pipe(response);
      });
    },
    generateBundle() {
      for (const name of files) this.emitFile({ type: "asset", fileName: `${base}/${name}`, source: readFileSync(join(root, name)) });
    },
  };
}

export default defineConfig({
  plugins: [react(), pdfjsFiles()],
  build: {
    outDir: "dist",
    emptyOutDir: true,
    // The microphone's audio worklet stays a file of its own: inlined as a data: URL, the page's
    // Content-Security-Policy (default-src 'self') refuses to load it, and no recording can start.
    assetsInlineLimit: (file) => (file.endsWith("capture-worklet.js") ? false : undefined),
    // The main interface, and the Mac app's always-on-top figure.
    rollupOptions: { input: { main: page("index.html"), presence: page("presence.html") } },
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      // The home node accepts only its own Host and Origin; present the proxy as same-origin.
      "/api": {
        target: home,
        changeOrigin: true,
        configure: (proxy) => proxy.on("proxyReq", (request) => request.removeHeader("origin")),
      },
    },
  },
});
