import create from "../../.wrangler/gif/core.mjs";
import wasm from "../../.wrangler/gif/core.wasm";
import {gifFallback, gifPathPrefix, gifSource} from "./gifroutes.js";

const inputlimit = 15_000_000;
const outputlimit = 8_000_000;
let core;
let busy = false;

async function readsource(source) {
  const response = await fetch(source, {redirect: "manual", signal: AbortSignal.timeout(5000)});
  if (!response.ok || !response.body || !response.headers.get("content-type")?.startsWith("video/mp4") ||
      Number(response.headers.get("content-length")) > inputlimit) {
    await response.body?.cancel();
    throw new Error("source unavailable or too large");
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  try {
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > inputlimit) throw new Error("source exceeds size limit");
      chunks.push(value);
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
  const clip = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    clip.set(chunk, offset);
    offset += chunk.length;
  }
  return clip;
}

/*//////////////////////////////////////////////////////////////////////*/

async function convert(clip) {
  const ffmpeg = core ??= await create({
    instantiateWasm(imports, receive) {
      const instance = new WebAssembly.Instance(wasm, imports);
      receive(instance, wasm);
      return instance.exports;
    },
  });
  ffmpeg.setLogger(() => {});
  ffmpeg.FS.writeFile("clip.mp4", clip);
  try {
    ffmpeg.ffprobe("-v", "error", "-f", "mov", "-select_streams", "v:0",
      "-show_entries", "stream=width,height,avg_frame_rate:format=duration", "-of", "json",
      "-o", "info.json", "clip.mp4");
    ffmpeg.reset();
    const {streams, format} = JSON.parse(ffmpeg.FS.readFile("info.json", {encoding: "utf8"}));
    const {width, height, avg_frame_rate} = streams[0] ?? {};
    const duration = Number(format?.duration);
    const [frames, seconds] = (avg_frame_rate ?? "").split("/").map(Number);
    const rate = frames / seconds;
    if (!(duration > 0 && duration <= 12 && width > 0 && height > 0 && rate > 0 && rate <= 60) ||
        width * height * duration * rate > 135_000_000 || Math.max(width, height) > 1280) {
      throw new Error("clip exceeds decoding limits");
    }
    const edge = duration <= 4 ? 360 : duration <= 8 ? 300 : 240;
    const fps = Math.min(rate, duration <= 4 ? 12 : duration <= 8 ? 10 : 8);
    const scale = `fps=${fps},scale='min(${edge},iw)':'min(${edge},ih)':force_original_aspect_ratio=decrease:flags=fast_bilinear`;
    const filters = duration <= 4
      ? scale + ",split[a][b];[a]fps=3,palettegen[p];[b][p]paletteuse=dither=bayer"
      : scale + ",format=rgb8";
    const result = ffmpeg.exec("-f", "mov", "-threads", "1", "-i", "clip.mp4", "-an", "-sn",
      "-filter_complex_threads", "1", "-filter_complex", filters,
      "-loop", "0", "-fs", String(outputlimit), "clip.gif");
    if (result) throw new Error("conversion failed");
    const image = ffmpeg.FS.readFile("clip.gif");
    if (image.byteLength >= outputlimit || image.at(-1) !== 0x3b ||
        new TextDecoder().decode(image.subarray(0, 6)) !== "GIF89a") {
      throw new Error("conversion did not produce a complete GIF within the size limit");
    }
    return image;
  } finally {
    ffmpeg.reset();
    for (const name of ["clip.mp4", "info.json", "clip.gif"]) {
      if (ffmpeg.FS.analyzePath(name).exists) ffmpeg.FS.unlink(name);
    }
  }
}

/*//////////////////////////////////////////////////////////////////////*/

export default {
  async fetch(request, env, context) {
    if (!["GET", "HEAD"].includes(request.method)) return new Response(null, {status: 405, headers: {allow: "GET, HEAD"}});
    const url = new URL(request.url);
    const source = gifSource(url.pathname);
    if (!source) return new Response(null, {status: 404});
    const key = new Request(url.origin + url.pathname.replace(gifPathPrefix, "/gif/"));
    const range = request.method === "GET" && request.headers.has("range");
    const lookup = range ? new Request(key, {headers: request.headers}) : key;
    const cached = await caches.default.match(lookup);
    if (cached) return request.method === "HEAD" ? new Response(null, cached) : cached;
    if (busy) return gifFallback(source);
    busy = true;
    try {
      const image = await convert(await readsource(source));
      const headers = {
        "content-type": "image/gif",
        "content-length": String(image.byteLength),
        "cache-control": "public, max-age=86400",
        "x-content-type-options": "nosniff",
      };
      const response = new Response(image, {headers});
      const stored = caches.default.put(key, response.clone());
      if (range) {
        await stored;
        return await caches.default.match(lookup) ?? response;
      }
      context.waitUntil(stored);
      return request.method === "HEAD" ? new Response(null, {headers}) : response;
    } catch (error) {
      console.warn("GIF conversion failed", error.message);
      return gifFallback(source);
    } finally {
      busy = false;
    }
  },
};
