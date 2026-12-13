import {graphql} from "./graphql.js";
import {timelineTweets} from "./normalize.js";

/*//////////////////////////////////////////////////////////////////////*/

function ownTweets(timelines, user) {
  const seen = new Set();
  const handle = user.screen_name.toLowerCase();
  return timelines.flatMap((timeline) => timelineTweets(timeline)).filter((tweet) => {
    const id = tweet.id_str;
    if (!/^\d+$/.test(id ?? "") || seen.has(id) || tweet.user?.screen_name?.toLowerCase() !== handle) return false;
    seen.add(id);
    return true;
  }).sort((left, right) => right.id_str.length - left.id_str.length ||
    right.id_str.localeCompare(left.id_str));
}

function xmlText(text) {
  const named = {amp: "&", lt: "<", gt: ">", quot: "\"", apos: "'"};
  return text.replace(/&(?:([a-z]+)|#(x[\da-f]+|\d+));/gi, (entity, name, number) => {
    if (name) return Object.hasOwn(named, name) ? named[name] : entity;
    const hex = number[0].toLowerCase() === "x";
    const point = Number.parseInt(hex ? number.slice(1) : number, hex ? 16 : 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : entity;
  });
}

function rssReplies(xml, user, count) {
  const handle = user.screen_name.toLowerCase();
  const tweets = new Map();
  for (const [, item] of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const title = item.match(/<title>([\s\S]*?)<\/title>/)?.[1];
    const creator = item.match(/<dc:creator>@([a-z\d_]{1,15})<\/dc:creator>/i)?.[1];
    const status = item.match(/<link>https?:\/\/[a-z\d.-]+\/([a-z\d_]{1,15})\/status\/(\d{1,30})(?:#m)?<\/link>/i);
    const id = item.match(/<guid(?:\s[^>]*)?>(\d{1,30})<\/guid>/)?.[1];
    if (!title || creator?.toLowerCase() !== handle || status?.[1]?.toLowerCase() !== handle ||
      !id || status[2] !== id) continue;
    const reply = xmlText(title).match(/^R to @([a-z\d_]{1,15}):\s*([\s\S]+)$/i);
    if (!reply || tweets.has(id)) continue;
    const created = item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1];
    tweets.set(id, {id_str: id, user, text: reply[2].trim(), created_at: created,
      reply_to: [{screen_name: reply[1]}]});
    if (tweets.size >= count) break;
  }
  return [...tweets.values()];
}

async function publicReplies(user, count) {
  if (!/^[a-z\d_]{1,15}$/i.test(user.screen_name)) return null;
  try {
    const response = await fetch("https://ruf.st/" + user.screen_name + "/with_replies/rss", {
      headers: {
        accept: "application/rss+xml, text/xml, application/xml",
        "user-agent": "twtembed/1.0",
      },
      signal: AbortSignal.timeout(4500),
      redirect: "manual",
      cf: {cacheTtlByStatus: {"200-299": 300, "300-599": 0}},
    });
    if (!response.ok || !response.body) {
      await response.body?.cancel();
      console.warn("public replies feed returned HTTP " + response.status);
      return null;
    }
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let size = 0;
    let xml = "";
    for (;;) {
      const {done, value} = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 512 * 1024) {
        await reader.cancel();
        return null;
      }
      xml += decoder.decode(value, {stream: true});
    }
    xml += decoder.decode();
    if (/<rss(?:\s|>)/i.test(xml)) return rssReplies(xml, user, count);
    console.warn("public replies feed did not return RSS");
    return null;
  } catch (error) {
    console.warn("public replies feed request failed", error?.cause?.code ?? error?.name);
    return null;
  }
}

/*//////////////////////////////////////////////////////////////////////*/

export async function fillPublicProfileReplies(profile, tab) {
  if (tab !== "replies" || profile.user?.protected || profile.timelineUnavailable !== undefined) return;
  const replies = await publicReplies(profile.user, 5);
  profile.tweets = replies ?? [];
  profile.timelineUnavailable = replies === null;
}

export async function profileTimeline(user, tab, sessions, readTweet, readFallback) {
  if (!tab || user.protected) return [];
  const query = (name, variables) => graphql(sessions, name, variables).catch(() => null);
  const count = 5;

  const variables = {screenName: user.screen_name, count, userId: user.id_str,
    includePromotedContent: false, withVoice: true, withV2Timeline: true};
  if (tab === "media") {
    const feeds = await Promise.all(["UserPhotoTimeline", "UserVideoTimeline"]
      .map((operation) => query(operation, {...variables, count: 20})));
    return feeds.some(Boolean) ? ownTweets(feeds, user) : null;
  }
  if (tab === "replies") {
    const timeline = await query("UserRepliesTimeline", variables);
    const replies = ownTweets([timeline], user).filter((tweet) => tweet.in_reply_to_status_id_str).slice(0, count);
    if (replies.length) return replies;
    return (await publicReplies(user, count)) ?? (timeline ? [] : null);
  }

  const tweets = timelineTweets(await query("UserTweets", {
    userId: user.id_str, count, includePromotedContent: false, withVoice: true, withV2Timeline: true,
  }));
  const pinnedids = new Set(user.pinned_tweet_ids ?? []);
  for (const tweet of tweets) {
    if (pinnedids.has(tweet.id_str)) tweet.pinned = true;
  }
  const missing = [...pinnedids].find((id) => !tweets.some((tweet) => tweet.id_str === id));
  if (missing) {
    const pinned = await readTweet(missing).catch(() => null);
    if (pinned?.text) tweets.unshift({...pinned, pinned: true});
  }
  return tweets.length ? tweets : readFallback().catch(() => []);
}
