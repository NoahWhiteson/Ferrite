import { createServer } from "node:http";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assetFilename, findAssets, imagesDir, orientations } from "./catalog.mjs";

const publicDir = new URL("./public/", import.meta.url);
const staticFiles = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/styles.css": ["styles.css", "text/css; charset=utf-8"],
  "/gallery.js": ["gallery.js", "text/javascript; charset=utf-8"],
};
const imageTypes = { jpg: "jpeg", png: "png", webp: "webp", gif: "gif", avif: "avif" };
const mcpVersions = new Set(["2025-03-26", "2025-06-18", "2025-11-25"]);
const searchTool = {
  name: "search_assets",
  description: "Search the curated website image library by visual description, color, subject, mood, or composition.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "Short visual query, for example blue sky background.", maxLength: 160 },
      orientation: { type: "string", enum: orientations },
      limit: { type: "integer", minimum: 1, maximum: 24 },
    },
    required: ["query"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: true, destructiveHint: false, openWorldHint: false },
};

function json(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-cache" });
  res.end(JSON.stringify(body));
}

function searchInput({ query = "", orientation, limit = 8, offset = 0 }) {
  if (typeof query !== "string" || query.length > 160) throw new Error("Use a query of 160 characters or fewer.");
  if (orientation && !orientations.includes(orientation)) throw new Error("Invalid orientation.");
  if (!Number.isInteger(limit) || limit < 1 || limit > 24) throw new Error("Limit must be between 1 and 24.");
  if (!Number.isSafeInteger(offset) || offset < 0) throw new Error("Offset must be a non-negative integer.");
  return { query, orientation, limit, offset };
}

async function streamFile(req, res, file, contentType, immutable = false) {
  const info = await stat(file).catch((error) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  if (!info?.isFile()) return json(res, 404, { error: "File not found." });
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": info.size,
    "Cache-Control": immutable ? "public, max-age=31536000, immutable" : "no-cache",
  });
  if (req.method === "HEAD") return res.end();
  createReadStream(file).on("error", () => res.destroy()).pipe(res);
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 16 * 1024) return null;
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { return null; }
}

async function handleMcp(req, res, origin) {
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return json(res, 405, { error: "Use POST for MCP requests." });
  }
  const message = await readJson(req);
  if (message?.jsonrpc !== "2.0" || typeof message.method !== "string") {
    return json(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid MCP request." } });
  }
  if (message.id === undefined) return res.writeHead(202).end();
  const response = { jsonrpc: "2.0", id: message.id };
  if (message.method === "initialize") {
    const requested = message.params?.protocolVersion;
    response.result = {
      protocolVersion: mcpVersions.has(requested) ? requested : "2025-11-25",
      capabilities: { tools: {} },
      serverInfo: { name: "ferrite-asset-library", version: "1.0.0" },
    };
  } else if (message.method === "ping") {
    response.result = {};
  } else if (message.method === "tools/list") {
    response.result = { tools: [searchTool] };
  } else if (message.method === "tools/call" && message.params?.name === searchTool.name) {
    try {
      const input = searchInput(message.params.arguments ?? {});
      const result = await findAssets({ ...input, origin });
      response.result = { content: [{ type: "text", text: JSON.stringify(result) }] };
    } catch (error) {
      response.result = { isError: true, content: [{ type: "text", text: error.message }] };
    }
  } else {
    response.error = { code: -32601, message: "Method or tool not found." };
  }
  json(res, 200, response);
}

export function createAssetServer({
  port = 4317,
  publicOrigin,
  corsOrigin = "",
} = {}) {
  const canonical = publicOrigin ? new URL(publicOrigin).origin : undefined;
  const hosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`]);
  if (canonical) hosts.add(new URL(canonical).host);
  const allowed = new Set(["http://localhost:1420", "http://127.0.0.1:1420", ...corsOrigin.split(",").map((value) => value.trim()).filter(Boolean)]);
  return createServer(async (req, res) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "no-referrer");
    const host = req.headers.host ?? "";
    if (!hosts.has(host)) return json(res, 421, { error: "Unrecognized Host. Check ASSET_LIBRARY_PUBLIC_ORIGIN." });
    const origin = canonical ?? `http://${host}`;
    const caller = req.headers.origin;
    if (caller && caller !== origin && !allowed.has(caller)) return json(res, 403, { error: "Origin is not allowed." });
    if (caller) {
      res.setHeader("Access-Control-Allow-Origin", caller);
      res.setHeader("Vary", "Origin");
    }
    try {
      const url = new URL(req.url ?? "/", origin);
      if (url.pathname === "/mcp") return await handleMcp(req, res, origin);
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.setHeader("Allow", "GET, HEAD");
        return json(res, 405, { error: "This endpoint is read-only." });
      }
      if (url.pathname === "/api/assets") {
        let input;
        try {
          input = searchInput({
            query: url.searchParams.get("q") ?? "",
            orientation: url.searchParams.get("orientation"),
            limit: Number(url.searchParams.get("limit") ?? 8),
            offset: Number(url.searchParams.get("offset") ?? 0),
          });
        } catch (error) {
          return json(res, 400, { error: error.message });
        }
        return json(res, 200, await findAssets({ ...input, origin }));
      }
      const filename = url.pathname.startsWith("/images/") ? url.pathname.slice(8) : "";
      if (assetFilename.test(filename)) {
        const extension = filename.split(".").pop();
        return await streamFile(req, res, new URL(filename, imagesDir), `image/${imageTypes[extension]}`, true);
      }
      if (Object.hasOwn(staticFiles, url.pathname)) {
        const [file, type] = staticFiles[url.pathname];
        return await streamFile(req, res, new URL(file, publicDir), type);
      }
      return json(res, 404, { error: "Not found." });
    } catch (error) {
      console.error(error);
      if (res.headersSent) res.destroy();
      else json(res, 500, { error: "The asset library is unavailable." });
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.env.PORT || 4317);
  const host = process.env.HOST || "127.0.0.1";
  const publicOrigin = process.env.ASSET_LIBRARY_PUBLIC_ORIGIN;
  createAssetServer({ port, publicOrigin, corsOrigin: process.env.ASSET_LIBRARY_CORS_ORIGINS }).listen(port, host, () => {
    console.log(`Asset Library listening at ${publicOrigin || `http://${host}:${port}`}`);
  });
}
