import {isPartialPost} from "../preview/format.js";
import {mergeArticle, normalizeArticle, normalizeTweet} from "./normalize.js";

const countfields = {
  reply_count: "replies",
  retweet_count: "retweets",
  favorite_count: "likes",
  view_count: "views",
  bookmark_count: "bookmarks",
  quote_count: "quotes",
};

/*//////////////////////////////////////////////////////////////////////*/

function noteFromPage(html, id) {
  for (const [, payload] of html.matchAll(/\bvalue:("(?:\\.|[^"\\])*")/g)) {
    if (!payload.includes(id) || !payload.includes("tweet_result_by_rest_id")) continue;
    try {
      const result = JSON.parse(JSON.parse(payload)).data?.tweet_result_by_rest_id?.result;
      const raw = result?.tweet ?? result;
      if (String(raw?.rest_id) !== id || !raw.note_tweet?.note_tweet_results?.result?.text) continue;
      const tweet = normalizeTweet(result);
      if (tweet?.user?.protected || tweet?.__typename === "TweetTombstone") return null;
      return tweet;
    } catch {
      continue;
    }
  }
  return null;
}

async function publicNote(tweet, id, read) {
  const screenname = tweet.user?.screen_name;
  const author = /^[a-z\d_]{1,15}$/i.test(screenname ?? "") ? screenname : "i";
  const bytes = await read(`https://x.com/${author}/status/${id}`, {
    accept: "text/html,application/xhtml+xml",
    maxBytes: 1_500_000,
    cacheTtl: 300,
    timeoutMs: 3_500,
    serviceName: "twitter tweet page",
  });
  return noteFromPage(new TextDecoder().decode(bytes), id);
}

async function publicRecord(id, read, maxBytes, timeoutMs) {
  const bytes = await read("https://api.fxtwitter.com/status/" + id, {
    accept: "application/json",
    maxBytes,
    cacheTtl: 300,
    timeoutMs,
    serviceName: "FxTwitter",
  });
  const record = JSON.parse(new TextDecoder().decode(bytes)).tweet;
  return String(record?.id) === id && !record.author?.protected ? record : null;
}

/*//////////////////////////////////////////////////////////////////////*/

function missingCount(tweet, field, name) {
  return tweet[field] == null && tweet.stats?.[name] == null && (name !== "views" || tweet.views?.count == null);
}

export function fillPostCounts(tweet, source) {
  if (!source || tweet.__typename === "TweetTombstone") return;
  for (const [field, name] of Object.entries(countfields)) {
    const value = source[field] ?? source.stats?.[name] ?? (name === "views" ? source.views?.count : undefined);
    if (value != null && missingCount(tweet, field, name)) tweet[field] = value;
  }
}

export function applyPostSupplement(tweet, fields) {
  const partial = isPartialPost(tweet);
  for (const [field, value] of Object.entries(fields)) {
    const count = countfields[field];
    if (field === "article") tweet.article = mergeArticle(tweet.article, value);
    else if (field === "quoted_status_id_str") tweet.quoted_status_id_str ??= value;
    else if (count ? missingCount(tweet, field, count) : partial) tweet[field] = value;
  }
}

export async function supplementPost(tweet, read, maxBytes, {countsOnly = false} = {}) {
  const id = String(tweet.id_str ?? tweet.id ?? "");
  if (!/^\d{1,30}$/.test(id) || tweet.__typename === "TweetTombstone" || tweet.user?.protected) return {};
  const fields = Object.entries(countfields).filter(([field, name]) => missingCount(tweet, field, name));
  const partial = !countsOnly && isPartialPost(tweet);
  if (!fields.length && !partial && (countsOnly || !tweet.article || (tweet.article.content && tweet.article.image))) return {};

  const [note, record] = await Promise.all([
    partial ? publicNote(tweet, id, read).catch(() => null) : null,
    publicRecord(id, read, maxBytes, countsOnly ? 3_200 : 2_000).catch(() => null),
  ]);
  const counts = Object.fromEntries(fields.flatMap(([field, name]) => {
    const count = [note?.[field], record?.[name]].find((value) => Number.isSafeInteger(value) && value >= 0);
    return Number.isSafeInteger(count) && count >= 0 ? [[field, count]] : [];
  }));
  if (countsOnly) return counts;
  const article = normalizeArticle(record?.article);
  if (article) counts.article = article;
  if (!tweet.quoting && /^\d{1,30}$/.test(record?.quote?.id ?? "")) counts.quoted_status_id_str = record.quote.id;
  if (!partial) return counts;

  const text = note?.text ?? (record?.is_note_tweet ? record.text : null);
  const preview = tweet.full_text ?? tweet.text ?? "";
  const end = tweet.display_text_range?.[1] ?? tweet.text_display_end;
  const visible = end == null ? preview : Array.from(preview).slice(0, end).join("");
  if (typeof text !== "string" || Array.from(text).length <= Array.from(visible.trimEnd()).length) return counts;

  return {
    ...counts,
    full_text: text,
    text,
    entities: note?.entities ?? {},
    richtext_tags: note?.richtext_tags,
    reply_text_start: note?.reply_text_start ?? 0,
    text_display_end: note?.text_display_end,
    resolved_links: {...tweet.resolved_links, ...note?.resolved_links},
    text_incomplete: false,
  };
}

/*//////////////////////////////////////////////////////////////////////*/

export async function fillQuotedPost(tweet, readTweet) {
  const id = tweet.quoted_status_id_str;
  if (tweet.quoting || !/^\d{1,30}$/.test(id ?? "") || id === (tweet.id_str ?? tweet.id)) return;
  const quoted = await readTweet(id).catch(() => null);
  if (quoted?.id_str === id) tweet.quoting = quoted;
}
