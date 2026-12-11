import { readFile } from "node:fs/promises";

export const dataDir = new URL("./data/", import.meta.url);
export const imagesDir = new URL("./public/images/", import.meta.url);
export const orientations = ["landscape", "portrait", "square"];
export const assetFilename = /^[a-f0-9]{64}\.(jpg|png|webp|gif|avif)$/;
const common = new Set("a an the for with and of to in on find show me looking need room some image images picture pictures website web site".split(" "));
const equivalents = {
  skies: "sky", clouds: "cloud", backgrounds: "background", mountains: "mountain",
  flowers: "flower", hills: "hill", dunes: "dune", gradients: "gradient",
  header: "hero", banner: "hero", copy: "headline", text: "headline",
  atmospheric: "atmosphere", minimalistic: "minimal", lavendar: "lavender",
};

export async function readCatalog(directory = dataDir) {
  return JSON.parse(await readFile(new URL("catalog.json", directory), "utf8"));
}

export async function readLabels(directory = dataDir) {
  return JSON.parse(await readFile(new URL("labels.json", directory), "utf8"));
}

function terms(text) {
  return (text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "").match(/[\p{L}\p{N}]+/gu) ?? [])
    .filter((term) => !common.has(term))
    .map((term) => equivalents[term] ?? term);
}

function orientationFor(width, height) {
  if (!(width && height)) return null;
  const ratio = width / height;
  return ratio >= 1.1 ? "landscape" : ratio <= 1 / 1.1 ? "portrait" : "square";
}

function publicAsset(entry, label, origin) {
  const orientation = orientationFor(entry.width, entry.height);
  const generated = [orientation, entry.width >= 1920 && orientation === "landscape" && "wide", entry.width >= 3000 && "high resolution"].filter(Boolean);
  return {
    id: entry.sha256,
    title: label?.title ?? entry.source.name.replace(/\.[^.]+$/, "").replace(/[_-]/g, " "),
    description: label?.description ?? "",
    tags: [...new Set([...(label?.tags ?? []), ...generated])],
    width: entry.width,
    height: entry.height,
    orientation,
    mimeType: entry.source.mimeType,
    url: new URL(`/images/${entry.filename}`, origin).href,
  };
}

export function searchAssets(catalog, labels, { query = "", orientation, limit = 8, offset = 0, origin }) {
  const tokens = [...new Set(terms(query))];
  const phrase = tokens.join(" ");
  const matches = catalog.assets.filter((entry) => assetFilename.test(entry.filename))
    .map((entry) => {
      const label = labels[entry.id];
      return publicAsset(entry, label?.sha256 === entry.sha256 ? label : undefined, origin);
    })
    .filter((asset) => !orientation || asset.orientation === orientation)
    .map((asset) => {
      const title = terms(asset.title);
      const tags = asset.tags.map(terms);
      const description = terms(asset.description);
      const searchable = new Set([...title, ...tags.flat(), ...description]);
      const matched = tokens.filter((token) => searchable.has(token));
      const score = matched.reduce((sum, token) => sum + 2 +
        (title.includes(token) ? 4 : 0) + (tags.some((tag) => tag.includes(token)) ? 3 : 0), 0) +
        (tokens.length > 1 && tags.some((tag) => tag.join(" ") === phrase) ? 7 : 0) +
        (tokens.length > 1 && title.join(" ").includes(phrase) ? 5 : 0);
      return { asset, matched: matched.length, score };
    })
    .filter((entry) => !tokens.length || entry.matched >= Math.max(1, Math.ceil(tokens.length / 2)))
    .sort((a, b) => b.matched - a.matched || b.score - a.score || a.asset.title.localeCompare(b.asset.title));
  const urls = new Set();
  const unique = matches.filter(({ asset }) => {
    if (urls.has(asset.url)) return false;
    urls.add(asset.url);
    return true;
  });
  return { total: unique.length, results: unique.slice(offset, offset + limit).map(({ asset }) => asset) };
}

export async function findAssets(input) {
  return searchAssets(await readCatalog(), await readLabels(), input);
}
