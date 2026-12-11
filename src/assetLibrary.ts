import { invoke } from "@tauri-apps/api/core";
import { isTauriApp } from "./projectPaths";

export const ASSET_LIBRARY_BASE =
  import.meta.env.VITE_ASSET_LIBRARY_URL?.trim() || "http://127.0.0.1:4317";

const orientations = ["landscape", "portrait", "square"];

export async function searchAssetLibrary(args: Record<string, unknown>): Promise<string> {
  const query = typeof args.query === "string" ? args.query.trim() : "";
  if (!query || query.length > 160) throw new Error("Use a visual search query of 1–160 characters.");
  const orientation = typeof args.orientation === "string" ? args.orientation : undefined;
  if (orientation && !orientations.includes(orientation)) throw new Error("Invalid image orientation.");
  const limit = args.limit ?? 8;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > 24) {
    throw new Error("Use a result limit between 1 and 24.");
  }

  const params = { base: ASSET_LIBRARY_BASE, query, orientation, limit };
  if (isTauriApp()) return invoke("asset_library_search", params);
  const endpoint = new URL("/api/assets", ASSET_LIBRARY_BASE);
  endpoint.search = new URLSearchParams({ q: query, limit: String(limit) }).toString();
  if (orientation) endpoint.searchParams.set("orientation", orientation);
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(8_000), redirect: "error" });
  if (!response.ok) throw new Error(`The asset library returned HTTP ${response.status}.`);
  return JSON.stringify(await response.json());
}
