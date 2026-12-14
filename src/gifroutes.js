export function gifSource(pathname) {
  const asset = pathname.match(/^\/gif\/([\w-]{1,80})\.gif$/)?.[1];
  return asset ? "https://video.twimg.com/tweet_video/" + asset + ".mp4" : null;
}

export function gifFallback(source) {
  return new Response(null, {status: 302, headers: {location: source, "cache-control": "no-store"}});
}

export async function gifResponse(request, converter, pathname, source) {
  if (converter) {
    try {
      const result = await fetch(converter.origin + pathname, {
        method: request.method,
        redirect: "manual",
        signal: AbortSignal.timeout(4500),
      });
      if (result.ok && result.headers.get("content-type") === "image/gif") return result;
      await result.body?.cancel();
    } catch {
      return gifFallback(source);
    }
  }
  return gifFallback(source);
}
