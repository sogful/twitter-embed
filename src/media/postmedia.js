import {dmcaPlaceholder, postImage} from "../preview/format.js";
import {gifPathPrefix, gifSource} from "./gifroutes.js";

export const MAX_MEDIA_ITEMS = 10;

export function safeLink(url) {
  if (typeof url !== "string" || url.length > 2_048) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

export function safeMediaUrl(value, gifOrigin) {
  const url = safeLink(value);
  if (!url) return null;
  const parsed = new URL(url);
  const converted = gifOrigin && parsed.origin === gifOrigin && gifSource(parsed.pathname);
  return converted || ["pbs.twimg.com", "video.twimg.com"].includes(parsed.hostname) ? url : null;
}

/*//////////////////////////////////////////////////////////////////////*/

function postMediaDetails(tweet) {
  return [
    ...(tweet?.mediaDetails ?? []),
    ...(tweet?.extended_entities?.media ?? []),
    ...(tweet?.entities?.media ?? []),
  ];
}

export function postMediaUnavailable(tweet) {
  return postMediaDetails(tweet).some((media) => {
    const availability = media.ext_media_availability ?? media.media_availability;
    return dmcaPlaceholder(media) || /^(?:unavailable)$/i.test(availability?.status ?? "") ||
      /^(?:deleted|dmca|dmcaed|copyright)$/i.test(availability?.reason ?? "");
  });
}

function pickMp4(variants, duration, compact) {
  const videos = variants.filter((variant) => (variant.content_type ?? variant.type) === "video/mp4")
    .sort((left, right) => (right.bitrate ?? 0) - (left.bitrate ?? 0));
  const estimated = videos.filter(({bitrate}) => bitrate > 0 && duration > 0);
  const maximum = 50_000_000;
  const fits = ({bitrate}) => bitrate * duration / 8000 <= maximum;
  if (!estimated.length) return {mp4: videos[0]};
  if (estimated.length === videos.length && !estimated.some(fits)) return {oversized: true};
  const preferred = compact ? estimated.find(({bitrate}) => bitrate * duration / 8000 <= 8_000_000) : estimated.find(fits);
  return {mp4: preferred ?? estimated.filter(fits).at(-1) ?? videos.find(({bitrate}) => !bitrate)};
}

function animationUrl(url, gifOrigin) {
  const source = gifOrigin && typeof url === "string" &&
    url.match(/^https:\/\/video\.twimg\.com\/tweet_video\/([\w-]{1,80})\.mp4(?:\?[^#]*)?$/);
  return source ? gifOrigin + gifPathPrefix + source[1] + ".gif" : url;
}

function playableMedia(variants, poster, duration, compactVideo, gif, gifOrigin) {
  if (gif) {
    const native = variants.find((variant) => (variant.content_type ?? variant.type) === "image/gif");
    const image = native?.url ?? native?.src ?? (/\.gif(?:\?|$)/i.test(poster ?? "") ? poster : null);
    if (image) return {url: image};
  }
  if (!gif && duration > 600_000) {
    const {mp4} = pickMp4(variants, 0, false);
    const watch = safeMediaUrl(mp4?.url ?? mp4?.src);
    return {url: poster, watch, oversized: !watch};
  }
  const {mp4, oversized} = pickMp4(variants, duration, compactVideo);
  const url = mp4?.url ?? mp4?.src ?? poster;
  return {url: gif ? animationUrl(url, gifOrigin) : url, oversized};
}

export function selectedPostMedia(shown, index, gifOrigin) {
  if (!shown || shown.__typename === "TweetTombstone" || shown.user?.protected) return [];
  const details = postMediaDetails(shown);
  const entries = new Map();
  const summary = shown.video;
  const images = new Set(details.map(({media_url_https}) => media_url_https).filter(Boolean));
  for (const media of details) {
    const poster = media.media_url_https;
    const video = media.type === "video" || media.type === "animated_gif";
    const same = poster && poster === summary?.poster;
    const variants = media.video_info?.variants?.length ? media.video_info.variants : same ? summary.variants ?? [] : [];
    const duration = media.video_info?.duration_millis ?? (same ? summary.durationMs : undefined);
    const url = dmcaPlaceholder(media) ?? (video
      ? playableMedia(variants, poster, duration, false, media.type === "animated_gif", gifOrigin).url : poster);
    const key = poster ?? media.id_str ?? url;
    if (key && (!entries.get(key) || dmcaPlaceholder(media))) entries.set(key, url);
  }
  for (const {url} of shown.photos ?? []) {
    if (url && !images.has(url)) entries.set(url, url);
  }
  if (summary && !images.has(summary.poster) &&
      !details.some(({type}) => type === "video" || type === "animated_gif")) {
    entries.set(summary.poster, playableMedia(summary.variants ?? [], summary.poster,
      summary.durationMs, false, summary.contentType === "gif", gifOrigin).url);
  }
  const urls = [...entries.values()];
  return index === undefined ? urls : index >= 1 ? [urls[index - 1]] : [];
}

export function postMedia(tweet, card = [], {includeFallback = true, compactVideo = false, gifOrigin} = {}) {
  const details = postMediaDetails(tweet);
  const videoPoster = tweet?.video?.poster;
  const summary = tweet?.video?.variants ?? [];
  const summaryDuration = tweet?.video?.durationMs;
  const removed = new Map(details.filter((media) => media.media_url_https && dmcaPlaceholder(media))
    .map((media) => [media.media_url_https, dmcaPlaceholder(media)]));
  const urls = [];
  const watch = new Set();
  let oversized = false;
  const addPlayable = ({url, watch: direct, oversized: tooLarge}) => {
    if (url) urls.push(url);
    if (direct) watch.add(direct);
    oversized ||= !!tooLarge;
  };
  for (const media of details) {
    const placeholder = dmcaPlaceholder(media) ?? removed.get(media.media_url_https);
    if (placeholder) {
      urls.push(placeholder);
      continue;
    }
    if (media.type === "video" || media.type === "animated_gif") {
      const duration = media.video_info?.duration_millis ??
        (videoPoster && videoPoster === media.media_url_https ? summaryDuration : undefined);
      addPlayable(playableMedia(media.video_info?.variants ?? [], media.media_url_https,
        duration, compactVideo, media.type === "animated_gif", gifOrigin));
    } else if (media.media_url_https) {
      urls.push(media.media_url_https);
    }
  }
  urls.push(...(tweet?.photos ?? []).map(({url}) => removed.get(url) ?? url).filter(Boolean));

  const video = details.find((media) => media.type === "video" || media.type === "animated_gif");
  const detailed = video?.video_info?.variants ?? [];
  const sources = new Set(detailed.map(({url, src}) => (url ?? src)?.split("?")[0]).filter(Boolean));
  const shared = summary.some(({url, src}) => sources.has((url ?? src)?.split("?")[0]));
  const removedVideo = removed.get(videoPoster) ?? dmcaPlaceholder(video);
  const gif = video?.type === "animated_gif" || tweet?.video?.contentType === "gif";
  if (removedVideo) urls.push(removedVideo);
  else if (!shared && !oversized) {
    addPlayable(playableMedia(summary, videoPoster,
      video?.video_info?.duration_millis ?? summaryDuration, compactVideo, gif, gifOrigin));
  }

  if (!urls.length && includeFallback) {
    const fallback = postImage({...tweet, quoting: null, ...(card.length ? {card: null, card_details: null, article: null} : {})}, true);
    if (fallback) urls.push(fallback);
  }
  const artwork = card.flatMap((component) => component.items ?? (component.accessory ? [component.accessory] : []))
    .map(({media}) => new URL(media.url)).map(({origin, pathname}) => origin + pathname);
  const unique = [...new Set(urls.map((url) => safeMediaUrl(url, gifOrigin)).filter(Boolean))].filter((url) => {
    const {origin, pathname} = new URL(url);
    return !artwork.includes(origin + pathname);
  });
  return {urls: unique, oversized, watch: [...watch]};
}
