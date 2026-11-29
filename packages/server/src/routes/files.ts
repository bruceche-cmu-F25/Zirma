/** Files for a message: put one up, and read one back. */
import { getFile, isSession } from "@zirma/core";
import { MAX_FILE_BYTES } from "../files.ts";
import { json, route, STREAMING } from "./table.ts";

export const FILE_ROUTES = [
  // Its bytes are the body. What it is, is made out from them (files.ts).
  route<Buffer>({
    method: "POST", path: "/api/files", access: "device", body: { bytes: { max: MAX_FILE_BYTES, tooBig: "A file can be 20 MB at most", code: "file_too_big" } },
    handle: async ({ home, query, body }) => json(201, await home.files.save({ name: query.get("name") ?? "file", bytes: body })),
  }),
  route({
    method: "GET", path: "/api/files/:id", access: "device",
    handle({ home, params, peer, res, needDev }) {
      const found = getFile(home.world, params.id);
      needDev(isSession(home.world, found.conversationId));
      // Read as it is sent: a 20 MB file held whole would stop every other answer while it was read.
      const stored = home.files.open(found.id);
      // The user's own file, but still only bytes to a browser: an image is shown as an image, anything else is
      // handed over as a download; neither may load or run anything.
      res.writeHead(200, {
        "Content-Type": found.kind === "image" ? found.type : found.kind === "pdf" ? "application/pdf" : "text/plain; charset=utf-8",
        "Content-Length": stored.size, "Cache-Control": peer.local ? "private, max-age=86400" : "no-store", "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        ...(found.kind === "image" ? {} : { "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(found.name)}` }),
      });
      stored.stream().on("error", () => res.destroy()).pipe(res);
      return STREAMING;
    },
  }),
];
