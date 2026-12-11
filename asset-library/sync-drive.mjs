import { createHash } from "node:crypto";
import { access, mkdir, open, rename, unlink, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir, imagesDir, readCatalog, readLabels } from "./catalog.mjs";

const formats = {
  "image/jpeg": ["jpg", (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  "image/png": ["png", (b) => b.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex"))],
  "image/webp": ["webp", (b) => b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP"],
  "image/gif": ["gif", (b) => /^GIF8[79]a$/.test(b.toString("ascii", 0, 6))],
  "image/avif": ["avif", (b) => b.toString("ascii", 4, 8) === "ftyp" && /avif|avis/.test(b.toString("ascii", 8, 32))],
};
const MAX_BYTES = 30 * 1024 * 1024;
const DRIVE = "https://www.googleapis.com/drive/v3/files";

async function drive(url, { token, key, fetcher }) {
  if (!token && key) url.searchParams.set("key", key);
  const response = await fetcher(url, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Google Drive request failed (HTTP ${response.status}). Verify folder access and credentials.`);
  return response;
}

async function* listImages(folderId, client, visited = new Set()) {
  if (visited.has(folderId)) return;
  visited.add(folderId);
  let next;
  do {
    const url = new URL(DRIVE);
    url.searchParams.set("q", `'${folderId}' in parents and trashed = false`);
    url.searchParams.set("fields", "nextPageToken,incompleteSearch,files(id,name,mimeType,size,md5Checksum,modifiedTime,imageMediaMetadata(width,height,rotation))");
    url.searchParams.set("supportsAllDrives", "true");
    url.searchParams.set("includeItemsFromAllDrives", "true");
    url.searchParams.set("pageSize", "1000");
    if (next) url.searchParams.set("pageToken", next);
    const { files, nextPageToken, incompleteSearch } = await (await drive(url, client)).json();
    if (incompleteSearch) throw new Error("Google Drive returned an incomplete folder listing.");
    for (const file of files ?? []) {
      if (!/^[\w-]+$/.test(file.id)) continue;
      if (file.mimeType === "application/vnd.google-apps.folder") {
        yield* listImages(file.id, client, visited);
      } else if (Object.hasOwn(formats, file.mimeType)) {
        yield file;
      }
    }
    next = nextPageToken;
  } while (next);
}

async function download(file, client) {
  const size = Number(file.size);
  if (size > MAX_BYTES) throw new Error(`${file.name} exceeds the 30 MB import limit.`);
  const url = new URL(`${DRIVE}/${file.id}?alt=media&supportsAllDrives=true`);
  const response = await drive(url, client);
  const chunks = [];
  let received = 0;
  for await (const chunk of response.body) {
    received += chunk.length;
    if (received > MAX_BYTES) throw new Error(`${file.name} exceeds the 30 MB import limit.`);
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks);
  if (size > 0 && size !== bytes.length) throw new Error(`${file.name} has an unexpected byte length.`);
  const [extension, matches] = formats[file.mimeType];
  if (!matches(bytes)) throw new Error(`${file.name} does not match its declared image format.`);
  return { bytes, extension };
}

export async function syncDrive({
  token,
  key,
  fetcher = fetch,
  data = dataDir,
  images = imagesDir,
}) {
  if (!token && !key) throw new Error("Set GOOGLE_DRIVE_ACCESS_TOKEN or GOOGLE_DRIVE_API_KEY.");
  const lockPath = new URL(".sync.lock", data);
  const lock = await open(lockPath, "wx").catch((error) => {
    if (error.code === "EEXIST") throw new Error("Another sync is running. Remove data/.sync.lock if that process has exited.");
    throw error;
  });
  const staging = new URL("catalog.next.json", data);
  try {
    const catalog = await readCatalog(data);
    if (!/^[\w-]+$/.test(catalog.folderId)) throw new Error("The catalog has an invalid Drive folder ID.");
    const labels = await readLabels(data);
    const assets = new Map(catalog.assets.map((asset) => [asset.id, asset]));
    const client = { token, key, fetcher };
    const report = { added: 0, updated: 0, unchanged: 0, needsTags: [], failed: [] };
    await mkdir(images, { recursive: true });
    for await (const file of listImages(catalog.folderId, client)) {
      const previous = assets.get(file.id);
      const source = {
        name: file.name,
        mimeType: file.mimeType,
        size: Number(file.size) || null,
        modifiedTime: file.modifiedTime ?? null,
        ...(file.md5Checksum ? { md5: file.md5Checksum } : {}),
      };
      const alreadyOnDisk = previous && await access(new URL(previous.filename, images)).then(() => true, () => false);
      if (alreadyOnDisk && previous.source.mimeType === source.mimeType && previous.source.size === source.size &&
          ((previous.source.md5 && source.md5 && previous.source.md5 === source.md5) ||
            (!previous.source.md5 && source.modifiedTime && previous.source.modifiedTime === source.modifiedTime))) {
        assets.set(file.id, { ...previous, source });
        report.unchanged++;
        continue;
      }
      try {
        const { bytes, extension } = await download(file, client);
        const sha256 = createHash("sha256").update(bytes).digest("hex");
        const filename = `${sha256}.${extension}`;
        const target = new URL(filename, images);
        const temporary = new URL(`.${filename}.next`, images);
        await writeFile(temporary, bytes);
        await rename(temporary, target);
        const { width, height, rotation } = file.imageMediaMetadata ?? {};
        const rotated = rotation === 1 || rotation === 3;
        assets.set(file.id, {
          id: file.id, filename, sha256, source,
          width: (rotated ? height : width) ?? null,
          height: (rotated ? width : height) ?? null,
        });
        report[previous ? "updated" : "added"]++;
      } catch (error) {
        report.failed.push({ id: file.id, name: file.name, error: error.message });
      }
    }
    for (const { id, source, sha256 } of assets.values()) {
      const label = labels[id];
      const reason = !label?.tags?.length ? "missing tags" : label.sha256 !== sha256 ? "image changed" : null;
      if (reason) report.needsTags.push({ id, name: source.name, sha256, reason });
    }
    await writeFile(staging, JSON.stringify({ ...catalog, assets: [...assets.values()] }, null, 2) + "\n");
    await rename(staging, new URL("catalog.json", data));
    return report;
  } finally {
    await unlink(staging).catch(() => {});
    await lock.close();
    await unlink(lockPath);
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  try {
    const report = await syncDrive({
      token: process.env.GOOGLE_DRIVE_ACCESS_TOKEN,
      key: process.env.GOOGLE_DRIVE_API_KEY,
    });
    console.log(JSON.stringify(report, null, 2));
    if (report.failed.length) process.exitCode = 1;
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
