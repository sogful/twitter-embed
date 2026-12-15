import {affiliationHandles, mergeArticle, normalizeTweet, tweetDisclosures} from "./normalize.js";
import {decodeEntities} from "../preview/format.js";
import {normalizework} from "./work.js";

export function* relayResults(html, key) {
  for (const [, payload] of html.matchAll(/\bvalue:("(?:\\.|[^"\\])*")/g)) {
    if (!payload.includes(key)) continue;
    try {
      const result = JSON.parse(JSON.parse(payload)).data?.[key];
      if (result) yield result;
    } catch {
      continue;
    }
  }
}

async function publicPage(url, read, cacheTtl) {
  const bytes = await read(url, {
    accept: "text/html,application/xhtml+xml",
    maxBytes: 1_500_000,
    cacheTtl,
    timeoutMs: 3_500,
    serviceName: "twitter public page",
  }).catch(() => null);
  return bytes ? new TextDecoder().decode(bytes) : "";
}

export async function fillpublicprofile(user, readprofile) {
  if (!Array.isArray(user.work_experience)) user.work_experience = normalizework(user.work_experience);
  const affiliates = user.affiliations?.length === 1;
  if (!user.screen_name || (!affiliates && user.work_experience !== undefined)) return;
  const profile = await readprofile({username: user.screen_name}).catch(() => null);
  if (!profile?.user || profile.user.screen_name?.toLowerCase() !== user.screen_name.toLowerCase()) return;
  if (affiliates) user.affiliations = affiliationHandles(user.affiliations, profile.user.affiliations);
  user.work_experience ??= profile.user.work_experience;
}

/*//////////////////////////////////////////////////////////////////////*/

export function parsePublicArticle(html, id) {
  let articleTweet = null;
  for (const {rest_id, result} of relayResults(html, "tweet_result_by_rest_id")) {
    const raw = result?.tweet ?? result;
    if (String(raw?.rest_id ?? rest_id) !== id || !raw?.article) continue;
    const tweet = normalizeTweet(result, id);
    if (!tweet?.article || tweet.__typename === "TweetTombstone" || tweet.user?.protected) continue;
    articleTweet = {
      ...articleTweet,
      ...Object.fromEntries(Object.entries(tweet).filter(([, value]) => value != null)),
      article: mergeArticle(tweet.article, articleTweet?.article),
    };
  }
  return articleTweet;
}

export async function readPublicArticle(originalUrl, id, read) {
  const url = new URL(originalUrl);
  const match = url.pathname.match(/^\/([a-z\d_]{1,15})\/(?:article|status(?:es)?)\//i);
  const alias = match && match[1].toLowerCase() !== "i" ? `https://x.com/${match[1]}/article/${id}` : null;
  const source = alias ?? `https://x.com/i/article/${url.pathname.split("/").filter(Boolean).at(-1)}`;
  const tweet = parsePublicArticle(await publicPage(source, read, 300), id);
  if (tweet && alias) tweet.article.url = alias;
  return tweet;
}

/*//////////////////////////////////////////////////////////////////////*/

export async function readPublicSpace(id, read) {
  const html = await publicPage("https://x.com/i/spaces/" + id, read, 45);
  for (const space of relayResults(html, "audio_space_by_rest_id")) {
    if (space.rest_id === id && space.metadata?.title) return space.metadata;
  }
  return null;
}

export async function readPublicDisclosures(url, id, read) {
  const fields = {};
  for (const {rest_id, result} of relayResults(await publicPage(url, read, 300), "tweet_result_by_rest_id")) {
    const tweet = result?.tweet ?? result;
    if (String(tweet?.rest_id ?? rest_id) !== id || tweet?.__typename === "TweetTombstone") continue;
    for (const [key, value] of Object.entries(tweetDisclosures(tweet))) {
      if (value) fields[key] = true;
    }
  }
  return fields;
}

/*//////////////////////////////////////////////////////////////////////*/

function htmlAttribute(tag, name) {
  const match = tag.match(
    new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i"),
  );
  return match?.[1] ?? match?.[2] ?? match?.[3] ?? null;
}

export function pageMetadataFromHtml(html) {
  const metadata = new Map();
  for (const match of html.matchAll(/<meta\b[^>]*>/gi)) {
    const tag = match[0];
    const key = (htmlAttribute(tag, "property") ?? htmlAttribute(tag, "name"))?.toLowerCase();
    const value = htmlAttribute(tag, "content");
    if (key && value !== null && !metadata.has(key)) {
      metadata.set(key, decodeEntities(value));
    }
  }

  return metadata;
}
