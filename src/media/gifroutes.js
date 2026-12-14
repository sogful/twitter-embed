export const gifPathPrefix = "/gif/v2/";

export function gifSource(pathname) {
  const asset = pathname.match(/^\/gif\/(?:v2\/)?([\w-]{1,80})\.gif$/)?.[1];
  return asset ? "https://video.twimg.com/tweet_video/" + asset + ".mp4" : null;
}

export function gifFallback(source) {
  return new Response(null, {status: 302, headers: {location: source, "cache-control": "no-store"}});
}

export async function gifResponse(request, converter, pathname, source) {
  if (converter) {
    try {
      const headers = new Headers();
      if (request.method === "GET") {
        for (const name of ["range", "if-range"]) {
          const value = request.headers.get(name);
          if (value) headers.set(name, value);
        }
      }
      const result = await fetch(converter.origin + pathname.replace(gifPathPrefix, "/gif/"), {
        method: request.method,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(4500),
      });
      if ((result.ok && result.headers.get("content-type") === "image/gif") || result.status === 416) return result;
      await result.body?.cancel();
    } catch {
      return gifFallback(source);
    }
  }
  return gifFallback(source);
}
