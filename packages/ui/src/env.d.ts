declare module "*.css";
/** Vite's `?url`: the address the file is served at, the file itself left as it is (PDF.js's worker). */
declare module "*?url" { const url: string; export default url; }

/** Vite's glob import, as used here (brand/Logo.tsx): each matching file's text, bundled in. And Vite's `DEV`, true
 * under `vite dev` (failure.ts); absent where Vite did not build the file (a test run by Node). */
interface ImportMeta {
  glob<T>(pattern: string, options: { query: "?raw"; import: "default"; eager: true }): Record<string, T>;
  readonly env?: { readonly DEV?: boolean };
}
