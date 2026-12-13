const shortPattern = /https?:\/\/t\.co\/[a-z\d]+/gi;
const maxLookups = 12;

function shortKey(value) {
  if (typeof value !== "string") return null;
  const match = value.match(/^https?:\/\/t\.co\/([a-z\d]+)$/i);
  return match ? "https://t.co/" + match[1] : null;
}

function httpUrl(value) {
  if (typeof value !== "string" || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

/*//////////////////////////////////////////////////////////////////////*/

async function followShortLink(short) {
  const signal = AbortSignal.timeout(1300);
  let url = short;
  try {
    for (let step = 0; step < 3; step += 1) {
      const options = {redirect: "manual", signal};
      let response = await fetch(url, {...options, method: "HEAD"});
      if ([403, 405, 501].includes(response.status)) {
        response = await fetch(url, options);
        await response.body?.cancel();
      }
      if (response.status < 300 || response.status >= 400) return null;
      const location = response.headers.get("location");
      const destination = location ? httpUrl(new URL(location, url).href) : null;
      if (!destination || destination === url) return null;
      url = shortKey(destination);
      if (!url) return destination;
    }
  } catch {
    return null;
  }
  return null;
}

/*//////////////////////////////////////////////////////////////////////*/

export async function unfurlPreviewLinks(...roots) {
  const known = new Map();
  const pending = new Set();
  const attachments = new Set();
  const sources = new Set();
  const displayObjects = new Set();
  const visited = new Set();

  function visit(value) {
    if (typeof value === "string") {
      for (const match of value.matchAll(shortPattern)) {
        const key = shortKey(match[0]);
        if (key) {
          sources.add(match[0]);
          pending.add(key);
        }
      }
      return;
    }
    if (!value || typeof value !== "object" || visited.has(value)) return;
    visited.add(value);
    if (value.text !== undefined || value.full_text !== undefined ||
      value.description !== undefined || value.screen_name) displayObjects.add(value);
    const key = shortKey(value.url ?? value.short_url);
    if (key && (value.media_url_https || value.media_url || ["photo", "video", "animated_gif"].includes(value.type))) {
      attachments.add(key);
    }
    const destination = httpUrl(value.unwound_url ?? value.expanded_url ?? value.expandedUrl);
    if (key && destination) {
      known.set(key, destination);
      const alias = shortKey(destination);
      if (alias && alias !== key) pending.add(alias);
    }
    for (const entry of Object.values(value)) visit(entry);
  }

  for (const root of roots) visit(root);
  const lookups = [...pending].filter((key) => !known.has(key) && !attachments.has(key)).slice(0, maxLookups);
  await Promise.all(lookups.map(async (key) => {
    const url = await followShortLink(key);
    if (url) known.set(key, url);
  }));
  const resolved = Object.create(null);
  for (const source of sources) {
    let url = known.get(shortKey(source));
    for (let step = 0; step < 3 && shortKey(url); step += 1) url = known.get(shortKey(url));
    if (url && !shortKey(url)) resolved[source] = url;
  }
  if (!Object.keys(resolved).length) return;
  for (const object of displayObjects) object.resolved_links = resolved;
  for (const object of visited) {
    for (const key of ["destination", "website", "url"]) {
      if (Array.isArray(object) || (key === "url" && (object.indices || object.expanded_url ||
        object.unwound_url || attachments.has(shortKey(object.url))))) continue;
      if (typeof object[key] === "string" && resolved[object[key]]) object[key] = resolved[object[key]];
    }
  }
}
