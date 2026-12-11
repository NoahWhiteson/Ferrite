const form = document.querySelector(".search");
const query = document.querySelector("#query");
const orientation = document.querySelector("#orientation");
const results = document.querySelector("#results");
const state = document.querySelector("#status");
const more = document.querySelector("#more");
const template = document.querySelector("#asset");
let offset = 0;
let request;

function renderAsset(asset) {
  const card = template.content.cloneNode(true);
  const link = card.querySelector(".preview");
  link.href = asset.url;
  link.setAttribute("aria-label", `Open ${asset.title} at full size`);
  const image = link.firstElementChild;
  image.src = asset.url;
  image.alt = asset.description || asset.title;
  card.querySelector("h2").textContent = asset.title;
  card.querySelector(".dimensions").textContent = asset.width && asset.height ? `${asset.width} × ${asset.height}` : "";
  card.querySelector(".description").textContent = asset.description;
  const tags = card.querySelector(".tags");
  for (const tag of asset.tags.slice(0, 6)) {
    const item = document.createElement("li");
    item.textContent = tag;
    tags.append(item);
  }
  results.append(card);
}

async function load(append = false) {
  request?.abort();
  request = new AbortController();
  const active = request;
  if (!append) {
    offset = 0;
    results.replaceChildren();
  }
  more.hidden = true;
  state.textContent = "Searching…";
  const params = new URLSearchParams({ q: query.value, limit: "12", offset: String(offset) });
  if (orientation.value) params.set("orientation", orientation.value);
  try {
    const response = await fetch(`/api/assets?${params}`, { signal: active.signal });
    if (!response.ok) throw new Error();
    const { total, results: images } = await response.json();
    if (active.signal.aborted) return;
    images.forEach(renderAsset);
    offset += images.length;
    state.textContent = total ? `${total} ${total === 1 ? "image" : "images"}` : "No images match this search.";
    more.hidden = offset >= total;
  } catch {
    if (!active.signal.aborted) state.textContent = "Couldn’t load the library. Try searching again.";
  }
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  void load();
});
orientation.addEventListener("change", () => void load());
more.addEventListener("click", () => void load(true));
void load();
