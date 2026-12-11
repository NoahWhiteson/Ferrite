# Ferrite Asset Library

Start the standalone gallery and API with Node 20 or newer.

```sh
npm --prefix asset-library start
```

The gallery opens at [http://127.0.0.1:4317](http://127.0.0.1:4317). Ferrite uses that origin by default. To use a hosted instance, set the Ferrite build variable `VITE_ASSET_LIBRARY_URL` to the service's HTTPS origin. On the service, set `ASSET_LIBRARY_PUBLIC_ORIGIN` to that same HTTPS origin so the API can return embeddable image URLs. The service binds to loopback by default. For a container, set `HOST=0.0.0.0` behind your reverse proxy, which should preserve the public Host header. A browser build served from a different origin can be listed in `ASSET_LIBRARY_CORS_ORIGINS` on the service.

## Read-only endpoints

- `GET /api/assets?q=blue+sky+background&orientation=landscape&limit=8&offset=0` returns ranked images with titles, descriptions, tags, URLs, dimensions, and the total result count. The query, orientation, limit, and offset are optional.
- `GET /images/<content-hash>.<ext>` returns the original image. The content hash keeps existing image links stable when a Drive upload is replaced.
- `POST /mcp` provides the same search as a read-only MCP tool for compatible agents.

## Import new Drive uploads

Set `GOOGLE_DRIVE_ACCESS_TOKEN` to a token with read-only access to the folder, or set `GOOGLE_DRIVE_API_KEY` if the folder is available to anyone with its link and the key has the Drive API enabled. Then run:

```sh
npm --prefix asset-library run sync
```

The importer walks the linked Drive folder and its subfolders. It records each Drive ID, source version, and file hash in `data/catalog.json`. Re-running it skips unchanged files. Modified files get a fresh image URL, and older files remain available at their original published URLs. The importer is a separate maintenance command and has no public endpoint.

The sync report lists images awaiting visual tags. For each entry in `needsTags`, inspect the image and add or update its Drive ID in `data/labels.json` with the reported `sha256`, a short title, a description, and tags covering subject, color, mood, composition, and suitable placement. The site reads that file on each search. Until reviewed, newly imported or changed images can be browsed by filename and any available orientation or size metadata.

Local URLs work in local previews. Use the hosted library or a project-bundled image for websites viewed elsewhere.
