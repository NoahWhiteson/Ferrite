import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { pathToFileURL } from "node:url";
import { join } from "node:path";
import { findAssets, imagesDir, readCatalog, readLabels } from "./catalog.mjs";
import { syncDrive } from "./sync-drive.mjs";

const origin = "http://127.0.0.1:4317";

test("stored images match their recorded bytes and reviewed labels contain tags", async () => {
  const catalog = await readCatalog();
  const labels = await readLabels();
  assert.ok(catalog.assets.length >= 15);
  for (const asset of catalog.assets) {
    const bytes = await readFile(new URL(asset.filename, imagesDir));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), asset.sha256);
    if (labels[asset.id]?.sha256 === asset.sha256) {
      assert.ok(labels[asset.id].tags.length >= 1);
    }
  }
  assert.ok(Object.keys(labels).length >= 15);
});

test("visual search ranks specific matches and supports orientation and paging", async () => {
  const sky = await findAssets({ query: "blue sky background", origin });
  assert.equal(sky.results[0].title, "Wispy clouds in a blue sky");
  const lavender = await findAssets({ query: "pastel lavender gradient", origin });
  assert.equal(lavender.results[0].title, "Lilac light field");
  const portrait = await findAssets({ query: "blue sky", orientation: "portrait", origin });
  assert.ok(portrait.results.every((asset) => asset.orientation === "portrait"));
  const second = await findAssets({ query: "blue sky background", limit: 1, offset: 1, origin });
  assert.equal(second.total, sky.total);
  assert.equal(second.results[0].url, sky.results[1].url);
});

test("Drive sync follows pages, skips unchanged bytes, and keeps older links after updates", async (t) => {
  const temporary = await mkdtemp(join(tmpdir(), "ferrite-drive-test-"));
  t.after(() => rm(temporary, { recursive: true, force: true }));
  const data = pathToFileURL(`${temporary}/data/`);
  const images = pathToFileURL(`${temporary}/images/`);
  await mkdir(data);
  await writeFile(new URL("catalog.json", data), JSON.stringify({ folderId: "folder", assets: [] }));
  await writeFile(new URL("labels.json", data), "{}");

  let downloads = 0;
  let version = 1;
  const fetcher = async (url) => {
    assert.equal(url.hostname, "www.googleapis.com");
    if (url.searchParams.get("alt") === "media") {
      downloads++;
      return new Response(Uint8Array.of(0xff, 0xd8, 0xff, version));
    }
    if (!url.searchParams.has("pageToken")) return Response.json({ files: [], nextPageToken: "next" });
    return Response.json({ files: [{
      id: "testFile", name: "Blue sky.jpg", mimeType: "image/jpeg", size: 4,
      md5Checksum: `digest-${version}`, modifiedTime: `version-${version}`,
      imageMediaMetadata: { width: 1200, height: 800 },
    }] });
  };

  const options = { key: "fixture-key", fetcher, data, images };
  const first = await syncDrive(options);
  assert.equal(first.added, 1);
  assert.equal(first.needsTags[0].id, "testFile");
  const [original] = (await readCatalog(data)).assets;
  assert.equal((await syncDrive(options)).unchanged, 1);
  assert.equal(downloads, 1);
  await writeFile(new URL("labels.json", data), JSON.stringify({
    testFile: { title: "Blue sky", tags: ["sky"], sha256: original.sha256 },
  }));
  version++;
  const changed = await syncDrive(options);
  assert.equal(changed.updated, 1);
  assert.equal(changed.needsTags[0].reason, "image changed");
  assert.equal((await syncDrive(options)).needsTags[0].reason, "image changed");
  const current = await readCatalog(data);
  assert.equal(current.assets.length, 1);
  assert.notEqual(current.assets[0].filename, original.filename);
  assert.equal((await readFile(new URL(original.filename, images))).length, 4);
});
