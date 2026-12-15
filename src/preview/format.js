import emojis from "../../assets/emojis.json" with {type: "json"};
import {decodeHTMLStrict} from "entities";

export const decodeEntities = (value) => decodeHTMLStrict(String(value ?? ""));

export const EMOJI = Object.freeze(emojis);
export const emspace = "\u2003";

const hasValue = (value) => value !== undefined && value !== null && value !== "";

function firstValue(...values) {
  return values.find(hasValue);
}

export function formatCount(value) {
  if (!hasValue(value)) return null;
  const count = Number(value);
  if (!Number.isFinite(count)) return null;
  if (count < 1000) return new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(count);

  const units = [
    { value: 1e12, suffix: "T" },
    { value: 1e9, suffix: "B" },
    { value: 1e6, suffix: "M" },
    { value: 1e3, suffix: "K" },
  ];
  const unit = units.find(({ value: threshold }) => Math.abs(count) >= threshold);
  return `${(count / unit.value).toFixed(count >= unit.value * 10 ? 0 : 1).replace(/\.0$/, "")}${unit.suffix}`;
}

export function formatDate(value, options) {
  if (!hasValue(value)) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("en", { ...options, timeZone: "UTC" }).format(date);
}

export function shortTwitterLink(url) {
  return url.replace(/^https?:\/\/(?:(?:www|mobile)\.)?(?:x\.com|twitter\.com)\/(?:[a-z\d_]{1,15}|i\/web)\/status(?:es)?\/(?=\d{1,30}(?:[/?#]|$))/i,
    "https://x.com/i/status/");
}

export function linkedText(text, url) {
  if (!url) return text;
  const label = String(text ?? "").replace(/\s*\r?\n\s*/g, " ").replace(/[\\[\]]/g, "\\$&");
  return `[${label}](${shortTwitterLink(url).replaceAll("(", "%28").replaceAll(")", "%29")})`;
}

export function limitNewlines(value) {
  return String(value ?? "").replace(/\r\n?/g, "\n").replace(/\n(?:[^\S\n]*\n){2,}/g, "\n\n");
}

export function cleanLocation(value) {
  const text = decodeEntities(value).replace(/\r\n?|[\u0085\u2028\u2029]/g, "\n")
    .replace(/^[\t \u00a0\u2000-\u200f\u2060\u2800\u3164\ufeff\u{1d159}]+$/gmu, "");
  return limitNewlines(text).trim();
}

/*//////////////////////////////////////////////////////////////////////*/

function safeEntityUrl(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(decodeEntities(value));
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : null;
  } catch {
    return null;
  }
}

function entityList(entities, name) {
  const value = entities?.[name];
  if (Array.isArray(value)) return value;
  return Array.isArray(value?.urls) ? value.urls : [];
}

export function entityDestination(entity, resolved = {}) {
  const candidate = entity.url ?? entity.short_url;
  const destination = entity.unwound_url ?? entity.expanded_url ?? entity.expandedUrl;
  return resolved[destination] ?? resolved[candidate] ?? destination ?? candidate;
}

export function literalMarkdown(value) {
  return value
    .replace(/[\\`*_~|\[\]<>]/g, "\\$&")
    .replace(/^([ \t]*)(?=#{1,}(?:\s|$)|[-+](?:\s|$)|\d+[.)](?:\s|$))|^([ \t]*)(?=-{2,}$)/gm,
      (prefix) => prefix + "\u200b");
}

function formatPlainText(text, hidden, resolved, literal) {
  text = decodeEntities(text);
  const tokens = /https?:\/\/[^\s<>\u3164]+|(?<![\p{L}\p{N}_])(?:@[a-z\d_]{1,15}\b|[#＃][\p{L}\p{M}\p{N}_]+|\$[a-z][a-z\d_]{0,14}\b)/giu;
  let position = 0;
  let formatted = "";
  for (const match of text.matchAll(tokens)) {
    const token = match[0];
    const segment = text.slice(position, match.index);
    formatted += literal ? literalMarkdown(segment) : segment;
    position = match.index + token.length;
    if (/^https?:\/\//i.test(token)) {
      const url = token.match(/^https?:\/\/t\.co\/[a-z\d]+/i)?.[0] ?? token;
      if (!hidden.has(url)) formatted += shortTwitterLink(safeEntityUrl(resolved[url]) ?? url);
      const suffix = token.slice(url.length);
      formatted += literal ? literalMarkdown(suffix) : suffix;
    } else if (token.startsWith("@")) {
      formatted += linkedText(token, "https://x.com/" + token.slice(1));
    } else {
      const query = encodeURIComponent(token.replace(/^＃/, "#"));
      formatted += linkedText(token, "https://x.com/search?q=" + query);
    }
  }
  const rest = text.slice(position);
  return formatted + (literal ? literalMarkdown(rest) : rest);
}

export function formatTextWithEntities(value, entities, resolved = {}, literal = false, richtext = []) {
  const text = String(value ?? "");
  const characters = Array.from(text);
  const offsets = [0];
  if (richtext.length) for (const character of characters) offsets.push(offsets.at(-1) + character.length);
  const styles = richtext.flatMap((tag) => {
    const start = offsets[Math.max(0, tag?.from_index)];
    const end = offsets[Math.min(characters.length, tag?.to_index)];
    const types = Array.isArray(tag?.richtext_types) ? tag.richtext_types : [];
    return end > start && (types.includes("Bold") || types.includes("Italic")) ? [{start, end, types}] : [];
  });
  const segment = (start, end) => {
    if (!styles.length) return formatPlainText(text.slice(start, end), hidden, resolved, literal);
    const cuts = [...new Set([start, end, ...styles.flatMap((style) => [style.start, style.end])
      .filter((offset) => offset > start && offset < end)])].sort((a, b) => a - b);
    return cuts.slice(1).map((right, index) => {
      const left = cuts[index];
      const types = styles.filter((style) => style.start <= left && style.end >= right).flatMap((style) => style.types);
      const marker = (types.includes("Bold") ? "**" : "") + (types.includes("Italic") ? "*" : "");
      const value = formatPlainText(text.slice(left, right), hidden, resolved, literal);
      return marker ? value.replace(/[^\r\n]+/g, (line) =>
        line.replace(/^(\s*)(\S(?:.*\S)?)(\s*)$/, "$1" + marker + "$2" + marker + "$3")) : value;
    }).join("");
  };
  const hidden = new Set(entityList(entities, "media").map((item) => item.url));
  const replacements = [];

  for (const entity of entityList(entities, "urls")) {
    const [first, last] = entity.indices ?? [entity.from_index, entity.to_index];
    const candidate = entity.url ?? entity.short_url;
    const url = safeEntityUrl(entityDestination(entity, resolved));
    if (!url || hidden.has(candidate)) continue;
    const match = candidate
      ? text.indexOf(candidate, Number.isInteger(first) ? Math.max(0, first - 2) : 0)
      : -1;
    if (match < 0 && (candidate || !Number.isInteger(first) || !Number.isInteger(last))) continue;
    const start = match >= 0 ? match : characters.slice(0, first).join("").length;
    const end = match >= 0 ? match + candidate.length : characters.slice(0, last).join("").length;
    replacements.push({start, end, value: url});
  }

  let formatted = "";
  let position = 0;
  for (const replacement of replacements.sort((left, right) => left.start - right.start)) {
    if (replacement.start < position || replacement.end <= replacement.start ||
      replacement.end > text.length) continue;
    formatted += segment(position, replacement.start);
    formatted += replacement.value;
    position = replacement.end;
  }
  return limitNewlines(formatted + segment(position, text.length)).trim();
}

export function isPartialPost(tweet) {
  return tweet?.text_incomplete ?? Boolean(tweet?.truncated || (tweet?.note_tweet?.id && !tweet.note_tweet.text));
}

export function squareLinkCard(card) {
  return card?.width > 0 && card.width === card.height && card.name?.split(":").at(-1) === "summary";
}

export function spaceIdFromUrl(url) {
  return typeof url === "string" ? url.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/i\/spaces\/(1[a-z\d]{12,24})(?:[/?#]|$)/i)?.[1] : undefined;
}

export function formatPostText(tweet) {
  const entities = tweet?.entities ?? {};
  const resolved = tweet?.resolved_links;
  const media = [
    ...entityList(entities, "media"),
    ...entityList(tweet?.extended_entities, "media"),
    ...(tweet?.mediaDetails ?? []),
  ];
  const quotedId = tweet?.quoting?.id_str ?? tweet?.quoting?.id;
  const quoteSuffix = /^\d+$/.test(quotedId) ? new RegExp("/status(?:es)?/" + quotedId + "(?:[/?#]|$)") : null;
  const articleIds = tweet?.article?.title ? [tweet.article.id, tweet.id_str ?? tweet.id].map(String) : [];
  const isArticleLink = (url) => {
    const id = url?.match(/^https?:\/\/(?:www\.|mobile\.)?(?:x|twitter)\.com\/[a-z\d_]{1,15}\/article\/(\d+)(?:[/?#]|$)/i)?.[1];
    return articleIds.includes(id);
  };
  const urls = entityList(entities, "urls").filter((entity) => {
    const destination = entityDestination(entity, resolved) ?? "";
    const spaceLink = tweet?.space?.id && spaceIdFromUrl(destination) === tweet.space.id;
    if (!spaceLink && !isArticleLink(destination) && !quoteSuffix?.test(destination)) return true;
    media.push(entity);
    return false;
  });
  let raw = String(tweet?.full_text ?? tweet?.text ?? "");
  const card = tweet?.card_details;
  if (!tweet?.article?.title && squareLinkCard(card)) {
    const trailing = raw.match(/https?:\/\/[^\s<>]+(?=\s*$)/i);
    if (trailing && [card.shortcut, card.destination].includes(trailing[0])) {
      raw = raw.slice(0, trailing.index).trimEnd();
    }
  }
  if (articleIds.length || tweet?.space?.id) {
    for (const [url] of raw.matchAll(/https?:\/\/[^\s<>()]+/gi)) {
      if (isArticleLink(url) || (tweet.space?.id && spaceIdFromUrl(url) === tweet.space.id)) media.push({url});
    }
  }
  const replyStart = Array.from(raw).slice(0, tweet?.reply_text_start ?? 0).join("").length;
  const repost = tweet?.manual_retweet ? raw.match(/^RT\s+@[a-z\d_]{1,15}(?=[:\s]|$):?\s*/i)?.[0].length ?? 0 : 0;
  const start = Math.max(replyStart, repost);
  const sliced = start ? raw.slice(start) : raw;
  const offset = start ? Array.from(raw.slice(0, start)).length : 0;
  return formatTextWithEntities(
    sliced,
    {...entities, urls: offset ? urls.map((entity) => entity.indices
      ? {...entity, indices: entity.indices.map((index) => index - offset)}
      : {...entity, from_index: entity.from_index - offset, to_index: entity.to_index - offset}) : urls, media},
    resolved,
    true,
    Array.isArray(tweet?.richtext_tags) ? tweet.richtext_tags.map((tag) => ({
      ...tag, from_index: tag?.from_index - offset, to_index: tag?.to_index - offset,
    })) : [],
  );
}

/*//////////////////////////////////////////////////////////////////////*/

function singleLine(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function quoteLine(tweet) {
  const quoted = tweet?.quoting;
  if (!quoted) return null;
  const username = quoted.user?.screen_name;
  const text = singleLine(formatPostText(quoted) || "Quoted tweet");
  const handle =
    username && /^[A-Za-z0-9_]{1,15}$/.test(username)
      ? linkedText(`@${username}`, `https://x.com/${username}`)
      : "Quoted tweet";
  return `> ${handle}: ${text}`;
}

function pollLines(poll) {
  if (!poll?.choices?.length) return null;
  const total = poll.choices.reduce((sum, choice) => sum + (Number(choice.count) || 0), 0);
  return poll.choices
    .slice(0, 4)
    .map((choice) => {
      const percent = total > 0 ? Math.round((Number(choice.count) / total) * 100) : 0;
      return `- ${choice.label} · ${percent}%`;
    })
    .join("\n");
}

function cardLine(card) {
  if (!card?.title && !card?.domain) return null;
  const title = card.title ? singleLine(card.title) : card.domain;
  const url = safeEntityUrl(card.destination);
  const label = url ? linkedText(title, url) : title;
  return [label, card.domain && card.domain !== title ? card.domain : null].filter(Boolean).join(" · ");
}

function noteLine(note) {
  const text = singleLine(note?.text);
  if (!text) return null;
  const url = safeEntityUrl(note.url);
  return url ? `Community note: ${linkedText(text, url)}` : `Community note: ${text}`;
}

/*//////////////////////////////////////////////////////////////////////*/

export function userBadges(user) {
  const badges = [];
  const label = user?.highlighted_label ?? user?.highlightedLabel ?? {};
  const labelType = String(label.user_label_type ?? label.userLabelType ?? "").toLowerCase();
  const labelDescription = String(label.description ?? "").toLowerCase();

  if (/government/.test(labelType) || /verified because.+government/.test(labelDescription)) {
    badges.push(EMOJI.government);
  } else if (/business|organization/.test(labelType) || /verified because.+official organization/.test(labelDescription)) {
    badges.push(EMOJI.business);
  } else if (user?.verified === true || user?.is_blue_verified === true) {
    badges.push(EMOJI.verified);
  }
  if (/automated|bot/.test(`${labelType} ${labelDescription}`)) badges.push(EMOJI.automated);
  if (user?.protected === true) badges.push(EMOJI.private);
  if (user?.professional) badges.push(EMOJI.professional);

  const translator = user?.is_translator === true || user?.misc?.is_translator === true;
  const translatorType = String(user?.translator_type ?? "").toLowerCase();
  if (translatorType === "moderator" || (translator && /moderator/.test(labelDescription))) {
    badges.push(EMOJI.translatorModerator);
  } else if (translator) {
    badges.push(EMOJI.translator);
  } else if (translatorType === "regular") {
    badges.push(EMOJI.globe);
  }

  return [...new Set(badges)];
}

/*//////////////////////////////////////////////////////////////////////*/

function postMetric(value, emoji, url, label) {
  const count = formatCount(value) ?? (url ? label : null);
  if (count == null) return null;
  return `${emoji} ${linkedText(count, url)}`;
}

function postMediaInfo(tweet) {
  const details = tweet?.mediaDetails ?? tweet?.extended_entities?.media ?? [];
  const photos = tweet?.photos ?? [];
  const video = tweet?.video;
  const mediaCount = Math.max(details.length, photos.length, video ? 1 : 0);
  if (!mediaCount) return null;
  const videoCount = details.filter((item) => item.type === "video" || item.type === "animated_gif").length;
  const label = videoCount === mediaCount ? "Video" : mediaCount === 1 ? "Media" : `${mediaCount} media items`;
  return `${EMOJI.media} ${label}`;
}

export function hasMediaWarning(tweet) {
  const warned = [tweet, ...(tweet?.mediaDetails ?? []), ...(tweet?.extended_entities?.media ?? []), ...(tweet?.entities?.media ?? [])];
  return warned.some((item) => item?.possibly_sensitive === true ||
    [item?.sensitive_media_warning, item?.ext_sensitive_media_warning].some((warning) =>
      warning === true || (warning && Object.values(warning).some(Boolean))));
}

export function dmcaPlaceholder(media) {
  const reason = media?.ext_media_availability?.reason ?? media?.media_availability?.reason;
  if (!/^(?:dmca|dmcaed|copyright)$/i.test(reason ?? "")) return null;
  const image = media.type === "video" || media.type === "animated_gif" ? "video-preview-img.png" : "dmca-med.jpg";
  return "https://pbs.twimg.com/static/dmca/" + image;
}

export function postImage(tweet, allowSensitive = false) {
  if (!allowSensitive && hasMediaWarning(tweet)) return null;
  const candidates = [
    tweet?.video?.poster,
    tweet?.photos?.[0]?.url,
    tweet?.mediaDetails?.[0]?.media_url_https,
    tweet?.extended_entities?.media?.[0]?.media_url_https,
    tweet?.entities?.media?.[0]?.media_url_https,
    tweet?.card?.binding_values?.thumbnail_image?.image_value?.url,
    tweet?.card?.binding_values?.thumbnail_image_original?.image_value?.url,
    tweet?.card_details?.image,
    tweet?.article?.image,
    tweet?.quoting ? postImage({...tweet.quoting, quoting: null}, allowSensitive) : null,
  ];
  const media = [...(tweet?.mediaDetails ?? []), ...(tweet?.extended_entities?.media ?? []), ...(tweet?.entities?.media ?? [])];
  const removed = media.filter(dmcaPlaceholder);

  for (const candidate of candidates) {
    if (typeof candidate !== "string") continue;
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" && ["pbs.twimg.com", "video.twimg.com"].includes(url.hostname)) {
        return dmcaPlaceholder(removed.find((item) => item.media_url_https === candidate)) ?? url.href;
      }
    } catch {
      continue;
    }
  }
  return dmcaPlaceholder(removed[0]);
}

/*//////////////////////////////////////////////////////////////////////*/

export function displayedPostText(tweet) {
  if (!tweet?.translation_only) return formatPostText(tweet);
  const translation = tweet.translation;
  return formatTextWithEntities(translation?.text, translation?.entities,
    translation?.resolved_links ?? tweet.resolved_links, true);
}

export function displayedTweet(tweet) {
  if (!tweet || tweet.retweeting) return tweet?.retweeting ?? tweet;
  const handle = tweet.manual_retweet;
  if (!/^[a-z\d_]{1,15}$/i.test(handle ?? "")) return tweet;
  const mention = tweet.entities?.user_mentions?.find?.((user) => user.screen_name?.toLowerCase() === handle.toLowerCase());
  return {...tweet, user: {screen_name: handle, name: mention?.name}};
}

export function postDescription(tweet) {
  const retweeter = tweet?.retweeting || tweet?.manual_retweet ? tweet.user?.screen_name : null;
  tweet = displayedTweet(tweet);
  const user = tweet?.user;
  const username = user?.screen_name ?? user?.username;
  const postId = tweet?.id_str ?? tweet?.id;
  const postUrl =
    typeof postId === "string" && /^\d{1,30}$/.test(postId)
      ? `https://x.com/${username && /^[A-Za-z0-9_]{1,15}$/.test(username) ? username : "i/web"}/status/${postId}`
      : null;
  const name = user?.name ?? (username ? `@${username}` : "twitter tweet");
  const badges = userBadges(user);
  const created = formatDate(tweet?.created_at, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const createdLink = created && postUrl ? linkedText(created, postUrl) : created;
  const text = displayedPostText(tweet);
  const lines = [[name, ...badges].filter(hasValue).join(" "), createdLink].filter(hasValue);

  if (username && postUrl) lines.push(linkedText(`@${username}`, `https://x.com/${username}`));
  if (tweet?.in_reply_to_screen_name && /^[A-Za-z0-9_]{1,15}$/.test(tweet.in_reply_to_screen_name)) {
    lines.push(`Replying to ${linkedText(`@${tweet.in_reply_to_screen_name}`, `https://x.com/${tweet.in_reply_to_screen_name}`)}`);
  }
  if (/^[a-z\d_]{1,15}$/i.test(retweeter ?? "")) {
    lines.push(linkedText("@" + retweeter, "https://x.com/" + retweeter) + " retweeted");
  }
  if (text) lines.push(text);
  else if (tweet?.translation_unavailable) lines.push("Translation to " + tweet.translation_unavailable + " is unavailable.");
  const quoted = quoteLine(tweet);
  if (quoted) lines.push(quoted);
  const poll = pollLines(tweet?.poll);
  if (poll) lines.push(poll);
  const card = cardLine(tweet?.card_details);
  if (card) lines.push(card);
  if (tweet?.article?.title) lines.push(`Article: ${singleLine(tweet.article.title)}`);
  const note = noteLine(tweet?.community_note);
  if (note) lines.push(note);
  if (tweet?.labels?.ai_generated) lines.push("Made with AI");
  if (tweet?.labels?.paid_partnership) lines.push("Paid partnership");
  if (tweet?.source) lines.push(`-# via ${singleLine(tweet.source)}`);

  const replies = firstValue(tweet?.reply_count, tweet?.stats?.replies);
  const retweets = firstValue(tweet?.retweet_count, tweet?.stats?.retweets);
  const likes = firstValue(tweet?.favorite_count, tweet?.stats?.likes);
  const views = firstValue(tweet?.view_count, tweet?.views?.count, tweet?.stats?.views);
  const quotes = Number(tweet?.quote_count) > 0 ? tweet.quote_count : null;
  const bookmarks = firstValue(tweet?.bookmark_count, tweet?.stats?.bookmarks);
  const metrics = [
    postMetric(
      replies,
      EMOJI.replies,
      postId ? `https://x.com/intent/tweet?in_reply_to=${postId}` : null,
      "Reply",
    ),
    postMetric(
      retweets,
      EMOJI.retweets,
      postId ? `https://x.com/intent/retweet?tweet_id=${postId}` : null,
      "Retweet",
    ),
    postMetric(
      likes,
      EMOJI.likes,
      postId ? `https://x.com/intent/like?tweet_id=${postId}` : null,
      "Like",
    ),
    postMetric(
      views,
      EMOJI.views,
    ),
    quotes != null ? `Quotes ${formatCount(quotes)}` : null,
    bookmarks != null ? `Bookmarks ${formatCount(bookmarks)}` : null,
  ].filter(Boolean);

  if (metrics.length) lines.push(metrics.join(emspace));
  if (postMediaInfo(tweet)) lines.push(postMediaInfo(tweet));
  if (tweet?.isEdited || (tweet?.edit_control?.edit_tweet_ids?.length ?? 0) > 1) {
    lines.push(`${EMOJI.edit} Edited`);
  }
  if (postUrl) lines.push(`${EMOJI.viewMore} ${linkedText("View tweet", postUrl)}`);

  return lines.join("\n");
}

/*//////////////////////////////////////////////////////////////////////*/

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function dominantColorFromImage(image) {
  const width = image.width;
  const height = image.height;
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) return null;

  const buckets = new Map();
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = image.getPixelAt(x, y) >>> 0;
      const r = (pixel >>> 24) & 255;
      const g = (pixel >>> 16) & 255;
      const b = (pixel >>> 8) & 255;
      const alpha = pixel & 255;
      if (alpha < 128) continue;

      const key = `${r >> 4},${g >> 4},${b >> 4}`;
      const bucket = buckets.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
      bucket.count += 1;
      bucket.r += r;
      bucket.g += g;
      bucket.b += b;
      buckets.set(key, bucket);
    }
  }

  const dominant = [...buckets.values()].sort((left, right) => right.count - left.count)[0];
  if (!dominant) return null;
  const hex = [dominant.r, dominant.g, dominant.b]
    .map((channel) => Math.round(channel / dominant.count).toString(16).padStart(2, "0"))
    .join("");
  return `#${hex}`;
}
