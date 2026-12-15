import routes from "../assets/routes.json" with {type: "json"};
import {gifResponse, gifSource} from "./media/gifroutes.js";
import {communityQuery, fillCommunityNames} from "./twitter/communities.js";
import {fetchConversation} from "./twitter/conversations.js";
import {UpstreamError, errorResponse, htmlResponse, isDiscordPreviewRequest, pageHtml} from "./preview/html.js";
import { Image } from "imagescript";
import { normalizedUsername, resolveTarget, xEquivalentUrl } from "./routes.js";

export { resolveTarget } from "./routes.js";
export {UpstreamError} from "./preview/html.js";
import {
  affiliationHandles,
  mergeArticle,
  normalizeAbout,
  normalizeStock,
  normalizeSyndicationTweet,
  normalizeSpotlights,
  normalizeTweet,
  normalizeUser,
  profilePageIdentity,
  profilePageTweets,
} from "./twitter/normalize.js";
import { loadSessions } from "./twitter/sessions.js";
import { graphql } from "./twitter/graphql.js";
import {fillPublicProfileReplies, profileTimeline} from "./twitter/timelines.js";
import {applyPostTranslation, defaultPostTranslation} from "./twitter/translations.js";
import { unfurlPreviewLinks } from "./twitter/unfurl.js";
import { metadataPreview, missingPreview, specializedPreview, unavailablePreview } from "./preview/pages.js";
import {applyPostSupplement, fillPostCounts, fillQuotedPost, supplementPost} from "./twitter/postfallback.js";
import {pageMetadataFromHtml, readPublicArticle, readPublicDisclosures, readPublicSpace} from "./twitter/publicpages.js";
import {spaceIdFromTweet} from "./twitter/spaces.js";
import {
  dominantColorFromImage,
  postDescription,
  postImage,
} from "./preview/format.js";
import {
  createPayload,
  intentComponentEmbed,
  postComponentEmbed,
  postMediaOnlyEmbed,
  profileComponentEmbed,
} from "./preview/embeds.js";
import {
  profileBanner,
  profileDescription,
  profileImage,
  profileTitle,
} from "./preview/profile.js";

const TWEET_MAX_BYTES = 1_000_000;
const PROFILE_MAX_BYTES = 4_000_000;
const BANNER_MAX_BYTES = 2_000_000;
const pageHosts = new Set(routes.pagehosts);
const TWEET_TOKEN_FEATURES = routes.syndication;

function tweetToken(tweetId) {
  return ((Number(tweetId) / 1e15) * Math.PI)
    .toString(36)
    .replace(/(0+|\.)/g, "");
}

async function readLimited(response, limit) {
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > limit) {
    throw new Error(`upstream response exceeded ${limit} bytes`);
  }

  if (!response.body) return new Uint8Array();
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new Error(`upstream response exceeded ${limit} bytes`);
    }
    chunks.push(value);
  }

  const body = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return body;
}

async function fetchFromX(url, {
  accept,
  maxBytes,
  cacheTtl,
  timeoutMs = 4_000,
  serviceName = "twitter syndication",
}) {
  const response = await fetch(url, {
    headers: {
      Accept: accept,
      "Accept-Language": "en-US,en;q=0.9",
      Referer: "https://platform.twitter.com/",
      "User-Agent":
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cf: { cacheTtl, cacheEverything: true },
  });

  if (!response.ok) {
    throw new UpstreamError(
      `${serviceName} returned HTTP ${response.status}`,
      response.status,
      response.headers.get("retry-after"),
    );
  }
  return readLimited(response, maxBytes);
}

/*//////////////////////////////////////////////////////////////////////*/

async function fetchAuthenticatedTweet(id, env) {
  const sessions = loadSessions(env);
  if (!sessions.length) return null;
  const data = await graphql(sessions, "TweetResultByRestId", {
    tweetId: id,
    withCommunity: true,
    includePromotedContent: false,
    withVoice: true,
    withBirdwatchNotes: true,
  });
  return normalizeTweet(data?.tweetResult?.result, id);
}

async function fetchSyndicationTweet(id) {
  const url = new URL("https://cdn.syndication.twimg.com/tweet-result");
  url.searchParams.set("id", id);
  url.searchParams.set("lang", "en");
  url.searchParams.set("token", tweetToken(id));
  url.searchParams.set("features", TWEET_TOKEN_FEATURES);
  const bytes = await fetchFromX(url.href, {
    accept: "application/json, text/plain, */*",
    maxBytes: TWEET_MAX_BYTES,
    cacheTtl: 300,
    timeoutMs: 4_000,
  });
  return normalizeSyndicationTweet(JSON.parse(new TextDecoder().decode(bytes)), id);
}

async function fetchTweet(id, env) {
  try {
    const tweet = await fetchAuthenticatedTweet(id, env);
    if (tweet?.id_str || tweet?.__typename === "TweetTombstone") return tweet;
  } catch (error) {
    console.warn("Authenticated twitter post lookup failed:", error?.message ?? error);
  }
  return fetchSyndicationTweet(id);
}

async function fetchStock(tweet, env) {
  if (tweet.stock) return tweet.stock;
  const text = String(tweet.full_text ?? tweet.text ?? "").replace(/https?:\/\/\S+/gi, "");
  const symbol = text.match(/(?<![\p{L}\p{N}_])\$([a-z][a-z\d]{0,14})\b/iu)?.[1]?.toUpperCase();
  const sessions = loadSessions(env);
  if (!sessions.length || !symbol) return null;
  try {
    return normalizeStock(await graphql(sessions, "smartTagHoverCardQuery", {assetSymbol: symbol}));
  } catch {
    return null;
  }
}

/*//////////////////////////////////////////////////////////////////////*/

export function parseSyndicationProfile(html) {
  const match = html.match(
    /<script\b(?=[^>]*\bid=["']__NEXT_DATA__["'])(?=[^>]*\btype=["']application\/json["'])[^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match) throw new Error("twitter syndication profile did not include its profile data");

  const pageProps = JSON.parse(match[1]).props?.pageProps ?? {};
  const entries = pageProps.timeline?.entries ?? [];
  const tweets = entries
    .filter((entry) => entry.type === "tweet" && entry.content?.tweet)
    .map((entry) => entry.content.tweet);
  const screenName = pageProps.headerProps?.screenName?.toLowerCase();
  const user = tweets.find(
    (tweet) => tweet.user?.screen_name?.toLowerCase() === screenName,
  )?.user;

  return {
    user: user ?? null,
    tweets,
    latestTweetId: pageProps.latest_tweet_id ?? tweets[0]?.id_str ?? null,
  };
}

function normalizeMonthYear(value) {
  const match = value?.match(/^([A-Za-z]+)\s+(\d{4})$/);
  if (!match) return value;
  const date = new Date(`${match[1]} 1, ${match[2]} 12:00:00 UTC`);
  return Number.isNaN(date.getTime()) ? value : date.toISOString();
}

function xProfileData(html, username) {
  if (!username) return null;
  const marker = `$username#_profile#${username}{}`;
  const markerIndex = html.indexOf(marker);
  if (markerIndex < 0) return null;

  const assignmentIndex = html.indexOf("l:$R[", markerIndex);
  const start = html.indexOf("{", assignmentIndex);
  if (assignmentIndex < 0 || start < 0) return null;

  let depth = 0;
  let quote = null;
  let escaped = false;
  let end = -1;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = null;
      continue;
    }

    if (character === '"' || character === "'") quote = character;
    else if (character === "{") depth += 1;
    else if (character === "}") {
      depth -= 1;
      if (depth === 0) {
        end = index + 1;
        break;
      }
    }
  }
  if (end < 0) return null;

  const source = html.slice(start, end);
  const readField = (name) => {
    const match = source.match(
      new RegExp(
        `(?:^|[,\\{])${name}:("(?:\\\\.|[^"\\\\])*"|!0|!1|true|false|null|-?\\d+(?:\\.\\d+)?)`,
      ),
    );
    if (!match) return undefined;
    if (match[1].startsWith('"')) return JSON.parse(match[1]);
    if (match[1] === "!0" || match[1] === "true") return true;
    if (match[1] === "!1" || match[1] === "false") return false;
    if (match[1] === "null") return null;
    return name === "restId" ? match[1] : Number(match[1]);
  };

  return {
    affiliateLabelDescription: readField("affiliateLabelDescription"),
    affiliateLabelUrl: readField("affiliateLabelUrl"),
    avatarUrl: readField("avatarUrl"),
    bannerUrl: readField("bannerUrl"),
    createdAtMs: readField("createdAtMs"),
    description: readField("description"),
    followers: readField("followers"),
    following: readField("following"),
    isBlueVerified: readField("isBlueVerified"),
    location: readField("location"),
    name: readField("name"),
    profileStatus: readField("profileStatus"),
    restId: readField("restId"),
    screenName: readField("screenName"),
    tweets: readField("tweets"),
    verifiedType: readField("verifiedType"),
  };
}

/*//////////////////////////////////////////////////////////////////////*/

async function fetchPageMetadata(originalUrl) {
  let url = new URL(originalUrl);
  const signal = AbortSignal.timeout(3500);
  try {
    for (let redirects = 0; redirects <= 3; redirects += 1) {
      const response = await fetch(url.href, {
        redirect: "manual",
        headers: {Accept: "text/html", "Accept-Language": "en-US,en;q=0.9", "User-Agent": "Discordbot/2.0"},
        signal,
      });
      const location = response.headers.get("location");
      if (response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        url = new URL(location, url);
        if (url.protocol !== "https:" || url.port || url.username || url.password ||
          !pageHosts.has(url.hostname) || /^\/(?:i\/flow\/)?(?:login|signup)(?:\/|$)/.test(url.pathname)) return null;
        continue;
      }
      if (!response.ok && response.status !== 404 && response.status !== 410) {
        await response.body?.cancel();
        return null;
      }
      const html = new TextDecoder().decode(await readLimited(response, PROFILE_MAX_BYTES));
      const metadata = pageMetadataFromHtml(html);
      const pick = (...keys) => keys.map((key) => metadata.get(key)).find((value) => value?.trim());
      return {
        status: response.status,
        title: pick("og:title", "twitter:title"),
        description: pick("og:description", "twitter:description", "description"),
        image: pick("og:image", "twitter:image"),
        memberCount: pick("twitter:data1"),
        inviter: pick("twitter:creator"),
      };
    }
  } catch {
    return null;
  }
  return null;
}

/*//////////////////////////////////////////////////////////////////////*/

function parseXProfilePage(html, target) {
  const metadata = pageMetadataFromHtml(html);
  const title = metadata.get("og:title") ?? metadata.get("twitter:title") ?? "";
  const identity = title.match(/^(.*?)\s+\(@?([A-Za-z0-9_]{1,15})\)\s+(?:on X|\/ X)$/i);
  const source = xProfileData(html, target.username);
  const username =
    source?.screenName ||
    (metadata.get("twitter:creator") ?? "").replace(/^@/, "") ||
    identity?.[2] ||
    target.username;
  const description =
    source?.description ??
    metadata.get("twitter:description") ??
    metadata.get("og:description") ??
    "";
  const avatar =
    source?.avatarUrl ?? metadata.get("og:image") ?? metadata.get("twitter:image");
  const banner = source?.bannerUrl ?? metadata.get("twitter:image");
  const statLabel = metadata.get("twitter:label1")?.toLowerCase();
  const statValue = metadata.get("twitter:data1");
  const compactCount = statValue?.match(/^([\d,.]+)\s*([KMB])?$/i);
  const multiplier = { k: 1e3, m: 1e6, b: 1e9 }[
    compactCount?.[2]?.toLowerCase()
  ] ?? 1;
  const postCount =
    statLabel === "posts" && compactCount
      ? Math.round(Number(compactCount[1].replaceAll(",", "")) * multiplier)
      : undefined;
  const joined =
    metadata.get("twitter:label2")?.toLowerCase() === "date joined"
      ? normalizeMonthYear(metadata.get("twitter:data2"))
      : undefined;
  const sourceDate = new Date(source?.createdAtMs);
  const hasExactDate = Number.isFinite(source?.createdAtMs) && !Number.isNaN(sourceDate.getTime());
  const createdAt = hasExactDate ? sourceDate.toISOString() : joined;
  const location =
    typeof source?.location === "string" ? source.location.trim() : undefined;
  const verifiedLabelType =
    typeof source?.verifiedType === "string" ? source.verifiedType : undefined;
  const affiliateLabelDescription =
    typeof source?.affiliateLabelDescription === "string"
      ? source.affiliateLabelDescription
      : undefined;
  const relayed = profilePageIdentity(html, username);
  const protectedAccount = relayed?.protected ?? (source?.profileStatus === "ProtectedFromViewer" ? true : undefined);
  const affiliations = affiliationHandles(relayed?.affiliations,
    /\bautomated\b/i.test(affiliateLabelDescription ?? "") ? null : source?.affiliateLabelUrl);
  const highlightedDescription = affiliations.length ? undefined : affiliateLabelDescription;

  if (!title && !description && !avatar) {
    throw new UpstreamError("twitter profile page did not include preview metadata", 502);
  }

  return {
    user: {
      ...(username ? { screen_name: username } : {}),
      id_str: source?.restId ?? relayed?.id_str,
      ...(relayed?.account_label ? {account_label: relayed.account_label} : {}),
      ...(protectedAccount !== undefined ? {protected: protectedAccount} : {}),
      ...(relayed?.professional ? {professional: relayed.professional} : {}),
      ...(source?.name || identity?.[1] ? { name: source?.name || identity[1] } : {}),
      ...(description ? { description } : {}),
      ...(avatar ? { profile_image_url_https: avatar } : {}),
      ...(banner ? { profile_banner_url: banner } : {}),
      ...(createdAt ? { created_at: createdAt } : {}),
      ...(!hasExactDate && joined ? {created_at_precision: "month"} : {}),
      ...(source?.followers !== undefined ? { followers_count: source.followers } : {}),
      ...(source?.following !== undefined ? { friends_count: source.following } : {}),
      ...(relayed?.favourites_count !== undefined ? {favourites_count: relayed.favourites_count} : {}),
      ...(source?.tweets !== undefined
        ? { statuses_count: source.tweets }
        : postCount !== undefined
          ? { statuses_count: postCount }
          : {}),
      ...(location ? { location } : {}),
      ...(source?.isBlueVerified === true ? { is_blue_verified: true } : {}),
      ...(affiliations.length ? {affiliations} : {}),
      ...(highlightedDescription || verifiedLabelType
        ? {
            highlighted_label: {
              ...(highlightedDescription
                ? { description: highlightedDescription }
                : {}),
              ...(typeof source?.affiliateLabelUrl === "string"
                ? { url: source.affiliateLabelUrl }
                : {}),
              ...(verifiedLabelType ? { user_label_type: verifiedLabelType } : {}),
            },
          }
        : {}),
    },
    tweets: !protectedAccount && (!target.tab || target.tab === "tweets") ? profilePageTweets(html, username) : [],
    latestTweetId: null,
  };
}

async function fetchSyndicationProfile({ username, userId, tab }) {
  const profilePath = username
    ? `screen-name/${encodeURIComponent(username)}`
    : `user-id/${encodeURIComponent(userId)}`;
  const url = `https://syndication.twitter.com/srv/timeline-profile/${profilePath}`;
  const bytes = await fetchFromX(url, {
    accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
    maxBytes: PROFILE_MAX_BYTES,
    cacheTtl: 1800,
    timeoutMs: 3_500,
  });
  const profile = parseSyndicationProfile(new TextDecoder().decode(bytes));
  if (tab && tab !== "tweets") profile.tweets = [];
  return profile;
}

async function fetchXProfilePage(target) {
  const path = target.username
    ? encodeURIComponent(target.username)
    : `i/user/${encodeURIComponent(target.userId)}`;
  const bytes = await fetchFromX(`https://x.com/${path}`, {
    accept: "text/html,application/xhtml+xml",
    maxBytes: PROFILE_MAX_BYTES,
    cacheTtl: 1800,
    serviceName: "twitter profile page",
  });
  return parseXProfilePage(new TextDecoder().decode(bytes), target);
}

function parseFxTwitterProfile(payload) {
  const source = payload?.user;
  if (!source || typeof source !== "object") {
    throw new Error("FxTwitter profile response did not include user data");
  }

  const verification = source.verification ?? {};
  const labelType =
    verification.type === "government"
      ? "GovernmentLabel"
      : verification.type === "organization"
        ? "BusinessLabel"
        : null;

  return {
    user: {
      id_str: source.id,
      screen_name: source.screen_name,
      name: source.name,
      description: source.description,
      profile_image_url_https: source.avatar_url,
      profile_banner_url: source.banner_url,
      location: source.location,
      url: source.website?.url,
      created_at: source.joined,
      protected: source.protected,
      verified: verification.verified === true,
      followers_count: source.followers,
      friends_count: source.following,
      statuses_count: source.statuses,
      favourites_count: source.likes,
      ...(labelType ? { highlighted_label: { user_label_type: labelType } } : {}),
    },
    tweets: [],
    latestTweetId: null,
  };
}

async function fetchFxTwitterProfile({ username, userId }) {
  const identifier = username ?? `id:${userId}`;
  const url = new URL(
    `https://api.fxtwitter.com/2/profile/${encodeURIComponent(identifier)}`,
  );
  url.searchParams.set("about_account", "1");
  const bytes = await fetchFromX(url.href, {
    accept: "application/json",
    maxBytes: PROFILE_MAX_BYTES,
    cacheTtl: 1800,
    serviceName: "FxTwitter",
  });
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  if (payload.code !== 200) {
    throw new UpstreamError(
      payload.message || `FxTwitter returned HTTP ${payload.code}`,
      payload.code,
    );
  }
  return parseFxTwitterProfile(payload);
}

async function fillProfileActivity(user) {
  const username = normalizedUsername(user.screen_name ?? user.username);
  const hasLikes = (user.favourites_count ?? user.favorites_count ?? user.stats?.likes) != null;
  if (!username || user.protected || (hasLikes && (user.statuses_count ?? user.stats?.posts) != null && user.created_at)) return;
  const userId = /^\d{1,30}$/.test(String(user.id_str)) ? user.id_str : null;
  const byId = userId ? await fetchFxTwitterProfile({userId}).catch(() => null) : null;
  const result = byId ?? await fetchFxTwitterProfile({username}).catch(() => null);
  const source = result?.user;
  if (source?.screen_name?.toLowerCase() !== username.toLowerCase() ||
      (user.id_str && source.id_str && String(user.id_str) !== String(source.id_str))) return;
  if (!hasLikes) user.favourites_count = source.favourites_count;
  user.statuses_count ??= user.stats?.posts ?? source.statuses_count;
  user.created_at ??= source.created_at;
}

/*//////////////////////////////////////////////////////////////////////*/

async function fetchAuthenticatedProfile(target, env, summary = false) {
  const sessions = loadSessions(env);
  if (!sessions.length) return null;

  let username = target.username;
  if (!username && target.userId) {
    const lookup = await graphql(sessions, "UsersByRestIds", { userIds: [String(target.userId)] });
    username = (lookup?.users ?? [])
      .map((item) => normalizeUser(item?.result ?? item))
      .find((user) => user?.screen_name)?.screen_name;
  }
  if (!username) return null;

  const userData = await graphql(sessions, "UserByScreenName", {
    screen_name: username,
    withSafetyModeUserFields: true,
  }).catch((error) => {
    if (summary) throw error;
    return null;
  });
  const authenticated = normalizeUser(userData?.user?.result);
  const publicprofile = !authenticated?.id_str && !summary
    ? await fetchXProfilePage({...target, username}).catch(() => null) : null;
  const user = authenticated?.id_str ? authenticated : publicprofile?.user;
  if (!user?.screen_name || !user.id_str) return null;
  if (summary) return {user, tweets: []};

  const [tweets, aboutData, spotlightData] = await Promise.all([
    profileTimeline(user, target.tab ?? "tweets", sessions, (id) => fetchAuthenticatedTweet(id, env), async () =>
      (publicprofile ?? await fetchXProfilePage({...target, username})).tweets),
    graphql(sessions, "AboutAccountQuery", { screenName: user.screen_name }).catch(() => null),
    graphql(sessions, "ProfileSpotlightsQuery", { screen_name: user.screen_name }).catch(() => null),
  ]);

  const about = aboutData ? normalizeAbout(aboutData) : null;
  if (about) user.about = about;
  if (about?.affiliations.length) {
    user.affiliations = affiliationHandles(user.affiliations, about.affiliations);
  }

  const spotlights = spotlightData ? normalizeSpotlights(spotlightData) : {};
  return {
    user,
    tweets: tweets ?? [],
    timelineUnavailable: tweets === null,
    locationSpotlight: spotlights.locationSpotlight,
    communities: spotlights.communities ?? [],
  };
}

async function fetchProfile(target, env, summary = false) {
  try {
    const authenticated = await fetchAuthenticatedProfile(target, env, summary);
    if (authenticated?.user) return authenticated;
  } catch (error) {
    console.warn("Authenticated twitter profile lookup failed:", error?.message ?? error);
  }
  try {
    return await fetchSyndicationProfile(target);
  } catch (error) {
    if (
      !(error instanceof UpstreamError) ||
      error.status < 400 ||
      error.status >= 600
    ) {
      throw error;
    }
    try {
      return await fetchXProfilePage(target);
    } catch (pageError) {
      if (
        !(pageError instanceof UpstreamError) ||
        pageError.status < 400 ||
        pageError.status >= 600
      ) {
        throw pageError;
      }
      return fetchFxTwitterProfile(target);
    }
  }
}

/*//////////////////////////////////////////////////////////////////////*/

async function fetchBannerColor(imageUrl) {
  if (typeof imageUrl !== "string") return null;
  let url;
  try {
    url = new URL(imageUrl);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.hostname !== "pbs.twimg.com") return null;

  try {
    const response = await fetch(url.href, {
      signal: AbortSignal.timeout(1_500),
      cf: { cacheTtl: 86_400, cacheEverything: true },
    });
    if (!response.ok || !response.headers.get("content-type")?.startsWith("image/")) return null;
    const bytes = await readLimited(response, BANNER_MAX_BYTES);
    const image = await Image.decode(bytes, { maxPixels: 750_000 });
    image.resize({ width: 64 });
    return dominantColorFromImage(image);
  } catch (error) {
    console.warn("Could not read the twitter profile banner color:", error);
    return null;
  }
}

function originalProfileUrl(target, user) {
  const username = user?.screen_name ?? user?.username ?? target.username;
  if (username && /^[A-Za-z0-9_]{1,15}$/.test(username)) return `https://x.com/${username}`;
  if (target.userId) return `https://x.com/i/user/${target.userId}`;
  return "https://x.com/";
}

async function profilePage(target, currentUrl, env) {
  const profile = await fetchProfile(target, env);
  const user = profile.user;
  if (!user) throw new UpstreamError("twitter did not return this profile", 404);
  if (user.protected) profile.tweets = [];
  const replies = fillPublicProfileReplies(profile, target.tab);
  const affiliations = user.affiliations?.length === 1 && user.screen_name
    ? fetchXProfilePage({username: user.screen_name}).then(({user: publicuser}) =>
      affiliationHandles(user.affiliations, publicuser?.affiliations)).catch(() => user.affiliations)
    : user.affiliations;
  const media = target.tab === "media";
  const banner = profileBanner(user);
  const [handles, color] = await Promise.all([
    affiliations, fetchBannerColor(banner),
    media ? unfurlPreviewLinks(user, profile.locationSpotlight, profile.communities) : replies.then(() => Promise.all([
      unfurlPreviewLinks(profile), fillCommunityNames(profile.tweets ?? [], communityQuery(env)),
    ])),
    fillProfileActivity(user),
  ]);
  if (handles?.length) user.affiliations = handles;
  const username = user?.screen_name ?? target.username;
  const title = profileTitle(user, username, target.userId);
  const description =
    profileDescription(user, media ? [] : profile.tweets) ||
    (username ? `No public profile details were returned for @${username}.` : "No public profile details were returned.");
  const avatar = profileImage(user);
  const base = originalProfileUrl(target, user);
  const originalUrl = target.tab === "replies" || target.tab === "media" ? base + "/" + target.tab : base;
  const componentEmbed = profileComponentEmbed(profile, target, color);

  return htmlResponse(
    pageHtml({
      title,
      description,
      image: banner ?? avatar,
      twitterImage: avatar ?? banner,
      color,
      currentUrl,
      originalUrl,
      componentEmbed,
      guest: target.guest,
    }),
  );
}

/*//////////////////////////////////////////////////////////////////////*/

function postOriginalUrl(tweet, id) {
  const username = tweet?.user?.screen_name;
  if (username && /^[A-Za-z0-9_]{1,15}$/.test(username)) {
    return `https://x.com/${username}/status/${id}`;
  }
  return `https://x.com/i/web/status/${id}`;
}

async function postPage(target, currentUrl, env) {
  const {id} = target;
  const tweet = await fetchTweet(id, env);
  if (target.mediaOnly) {
    const {url, componentEmbed} = postMediaOnlyEmbed(tweet, target.mediaIndex, target.gifOrigin);
    if (url) return new Response(null, {status: 302, headers: {
      Location: url, "Cache-Control": "no-store", Vary: "User-Agent",
    }});
    return componentEmbed ? htmlResponse(pageHtml({
      title: "Tweet media", description: "", currentUrl, originalUrl: xEquivalentUrl(new URL(currentUrl)),
      componentEmbed, guest: target.guest,
    })) : new Response(null, {status: 404});
  }
  if (tweet?.__typename === "TweetTombstone" || tweet?.__typename === "TweetUnavailable" || tweet?.user?.protected) {
    return unavailablePostResponse(tweet.notice ? tweet : normalizeTweet(tweet, id), target, currentUrl);
  }
  if (!tweet || !(tweet.id_str || tweet.id || tweet.text || tweet.full_text)) {
    const originalUrl = xEquivalentUrl(new URL(currentUrl));
    return previewResponse(missingPreview(target, originalUrl), currentUrl, originalUrl, target.guest);
  }

  const conversationPromise = fetchConversation(target, tweet, env, fetchSyndicationTweet);
  const source = tweet.retweeting ?? tweet;
  const earlySupplement = supplementPost(source, fetchFromX, TWEET_MAX_BYTES);

  let authorProfile = null;
  const username = normalizedUsername(tweet.user?.screen_name);
  if (username && !tweet.user?.profile_banner_url) {
    try {
      authorProfile = await fetchProfile({ username }, env, true);
    } catch (error) {
      console.warn("Could not enrich the twitter post author profile:", error);
    }
  }
  const conversation = await conversationPromise;
  const user = {
    ...tweet.user,
    ...Object.fromEntries(Object.entries(authorProfile?.user ?? {}).filter(([, value]) => value != null)),
  };
  if (user.protected) return unavailablePostResponse(normalizeTweet({...tweet, user}, id), target, currentUrl);
  const enrichedTweet = {
    ...conversation.focal,
    ...Object.fromEntries(Object.entries(tweet).filter(([, value]) => value != null)),
    restricted_actions: [...new Set([...(conversation.focal?.restricted_actions ?? []), ...(tweet.restricted_actions ?? [])])],
    id_str: id,
    user,
  };
  const shown = enrichedTweet.retweeting ?? enrichedTweet;
  const spaceId = spaceIdFromTweet(shown);
  const shownId = String(shown.id_str ?? shown.id ?? id);
  const context = [...(conversation.ancestors ?? []), ...(conversation.replies ?? [])].slice(-9);
  const [stock] = await Promise.all([
    fetchStock(enrichedTweet, env),
    ((shown.id_str ?? shown.id) === (source.id_str ?? source.id)
      ? earlySupplement : supplementPost(shown, fetchFromX, TWEET_MAX_BYTES)).then(async (fields) => {
      applyPostSupplement(shown, fields);
      await fillQuotedPost(shown, (id) => fetchTweet(id, env));
      if (shown.article && (!shown.article.content || (shown.view_count ?? shown.views?.count ?? shown.stats?.views) == null)) {
        const publicArticle = await readPublicArticle(postOriginalUrl(shown, shownId), shownId, fetchFromX);
        if (publicArticle) {
          fillPostCounts(shown, publicArticle);
          shown.article = mergeArticle(shown.article, publicArticle.article);
        }
      }
      return unfurlPreviewLinks(enrichedTweet, conversation.ancestors, conversation.replies);
    }),
    target.language && applyPostTranslation(shown, id, target.language, loadSessions(env)),
    fillCommunityNames([enrichedTweet, ...(conversation.ancestors ?? []), ...(conversation.replies ?? [])], communityQuery(env)),
    spaceId && readPublicSpace(spaceId, fetchFromX).then((space) => {
      if (space && !space.disallow_join && !space.is_employee_only) shown.space = {...space, id: spaceId};
    }),
    !shown.labels && readPublicDisclosures(postOriginalUrl(shown, shownId), shownId, fetchFromX)
      .then((labels) => { shown.labels = labels; }),
    Promise.all(context.map(async (post) => {
      const tweet = post.retweeting ?? post;
      applyPostSupplement(tweet, await supplementPost(tweet, fetchFromX, TWEET_MAX_BYTES, {countsOnly: true}));
    })),
  ]);
  if (stock) enrichedTweet.stock = stock;
  const displayName = shown.user?.name ?? (username ? `@${username}` : "twitter tweet");
  const title = `${displayName} on twitter`;
  const description = postDescription(enrichedTweet) || title;
  const originalUrl = postOriginalUrl(tweet, id);
  const render = () => postComponentEmbed(enrichedTweet, id, originalUrl, null, conversation, target.guest, target.gifOrigin);
  let componentEmbed = render();
  if (!target.language && !shown.translation) {
    shown.translation = await defaultPostTranslation(shown, id, loadSessions(env), componentEmbed);
    if (shown.translation) componentEmbed = render();
  }

  return htmlResponse(
    pageHtml({
      title,
      description,
      image: postImage(shown) ?? profileImage(shown.user),
      twitterImage: postImage(shown) ?? profileImage(shown.user),
      currentUrl,
      originalUrl,
      componentEmbed,
      guest: target.guest,
    }),
  );
}

async function unavailablePostResponse(tweet, target, currentUrl) {
  const originalUrl = xEquivalentUrl(new URL(currentUrl));
  if (["unavailable", "age-restricted"].includes(tweet?.notice?.kind) &&
    /^https:\/\/x\.com\/(?!i\/)[a-z\d_]{1,15}\/status(?:es)?\//i.test(originalUrl)) {
    const publicArticle = await readPublicArticle(originalUrl, target.id, fetchFromX);
    if (publicArticle) {
      const metadata = tweet.notice.kind === "unavailable" ? await fetchPageMetadata(originalUrl) : null;
      const notice = metadata?.description
        ? normalizeTweet({__typename: "TweetTombstone", tombstone: {text: metadata.description}}, target.id).notice
        : tweet.notice;
      tweet = {...tweet, notice, publicArticle};
    }
  }
  const description = tweet?.notice?.text ?? "This tweet is unavailable.";
  const componentEmbed = postComponentEmbed(tweet, target.id, originalUrl, null, {}, target.guest);
  return htmlResponse(pageHtml({title: "Tweet on twitter", description, currentUrl, originalUrl, componentEmbed, guest: target.guest}));
}

/*//////////////////////////////////////////////////////////////////////*/

function previewResponse(preview, currentUrl, originalUrl, guest) {
  const {required, optional, footer, compact, originalUrl: canonical, ...metadata} = preview;
  originalUrl = canonical ?? originalUrl;
  const componentEmbed = createPayload(required, optional, null, originalUrl, guest, footer, compact);
  return htmlResponse(pageHtml({...metadata, currentUrl, originalUrl, componentEmbed, guest}));
}

async function specializedPage(target, currentUrl, originalUrl, env) {
  const sessions = loadSessions(env);
  let metadataPromise;
  const pageMetadata = () => metadataPromise ??= fetchPageMetadata(originalUrl);
  const readQuery = async (query, variables) => {
    if (!sessions.length) return null;
    try {
      const data = await graphql(sessions, query, variables);
      if (query !== "communityTimelineMediaQuery" && query !== "ArticleByEntityIdQuery") await unfurlPreviewLinks(data);
      return data;
    } catch {
      return null;
    }
  };
  const readTweet = async (id) => {
    const tweet = await fetchTweet(id, env).catch(() => null);
    if (tweet && !tweet.user?.protected) {
      applyPostSupplement(tweet, await supplementPost(tweet, fetchFromX, TWEET_MAX_BYTES));
    }
    return tweet;
  };
  const readHistory = (username) => fetchUsernameHistory(username, env);
  const readContact = async (username) => {
    try {
      const url = new URL("https://twt.boomlings.eu.org/");
      url.searchParams.set("screenname", username);
      const response = await fetch(url, {signal: AbortSignal.timeout(5000)});
      if (!response.ok) return null;
      const data = await response.json();
      return data?.found === true ? data : null;
    } catch {
      return null;
    }
  };
  const readProfile = async (username) => {
    try {
      const {user} = await fetchXProfilePage({username});
      return (user?.created_at || user?.id_str) && user.screen_name?.toLowerCase() === username.toLowerCase() ? user : null;
    } catch {
      return null;
    }
  };
  const readArticle = (url, id) => readPublicArticle(url, id, fetchFromX);
  const readSpace = (id) => readPublicSpace(id, fetchFromX);
  const preview = await specializedPreview({...target, originalUrl}, {
    readQuery, readTweet, readArticle, readSpace, pageMetadata, readHistory, readProfile, readContact,
  });
  const fallback = preview ?? metadataPreview(await pageMetadata(), target, originalUrl) ?? unavailablePreview(target, originalUrl);
  return previewResponse(fallback, currentUrl, originalUrl, target.guest);
}

async function fetchUsernameHistory(username, env) {
  const token = env.MEMORY_LOL_TOKEN?.trim();
  if (!token || !normalizedUsername(username)) return null;
  try {
    const response = await fetch("https://api.memory.lol/v1/tw/" + encodeURIComponent(username), {
      headers: {Authorization: "Bearer " + token, Accept: "application/json"},
      redirect: "manual",
      signal: AbortSignal.timeout(2500),
    });
    if (!response.ok) return null;
    return JSON.parse(new TextDecoder().decode(await readLimited(response, 128_000)));
  } catch {
    return null;
  }
}

/*//////////////////////////////////////////////////////////////////////*/

function intentPage(target, currentUrl) {
  const actionLabels = {
    tweet: "Write a tweet",
    retweet: "Retweet",
    like: "Like a tweet",
    follow: "Follow an account",
    user: "View an twitter profile",
  };
  const title = `${actionLabels[target.action] ?? "twitter intent"} on twitter`;
  const description = target.text
    ? `${actionLabels[target.action] ?? "twitter intent"}: ${target.text}`
    : `${actionLabels[target.action] ?? "Continue"} using twitter's web intent.`;
  const componentEmbed = intentComponentEmbed(target);
  return htmlResponse(
    pageHtml({
      title,
      description,
      currentUrl,
      originalUrl: target.originalUrl,
      componentEmbed,
      guest: target.guest,
    }),
  );
}

/*//////////////////////////////////////////////////////////////////////*/

export async function handleRequest(request, env = {}) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return new Response("Method not allowed", {
      status: 405,
      headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const url = new URL(request.url);
  const configured = URL.parse(env.GIF_CONVERTER_ORIGIN?.trim() ?? "");
  const converter = configured?.protocol === "https:" && !configured.username && !configured.password &&
    configured.origin !== url.origin ? configured : null;
  const source = gifSource(url.pathname);
  if (source) return gifResponse(request, converter, url.pathname, source);
  if (url.pathname === "/health") {
    const response = new Response("ok", { headers: { "Content-Type": "text/plain; charset=utf-8" } });
    return request.method === "HEAD" ? new Response(null, response) : response;
  }
  if (url.pathname === "/" && !url.searchParams.get("url") &&
    !/^\d{1,30}$/.test(url.searchParams.get("post_id") ?? "") && env.ASSETS) {
    return env.ASSETS.fetch(request);
  }
  const target = resolveTarget(url);
  if (!target) {
    const response = new Response(
      "Use a twitter profile, tweet, or supported web-intent URL. Replace x.com with x.com.coolsite.cv.",
      { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } },
    );
    return request.method === "HEAD" ? new Response(null, response) : response;
  }

  if (!isDiscordPreviewRequest(request)) {
    return new Response(null, {
      status: 302,
      headers: {
        Location: xEquivalentUrl(url, true),
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }

  if (converter) target.gifOrigin = url.origin;

  try {
    let response;
    if (target.type === "post") {
      response = await postPage(target, url.href, env);
    } else if (target.type === "profile") {
      response = await profilePage(target, url.href, env);
    } else if (target.type === "intent") {
      response = intentPage({...target, originalUrl: xEquivalentUrl(url)}, url.href);
    } else {
      response = await specializedPage(target, url.href, xEquivalentUrl(url), env);
    }
    if (request.method === "HEAD") return new Response(null, response);
    return response;
  } catch (error) {
    if (!(error instanceof UpstreamError)) {
      console.error("Failed to build an twitter embed preview:", error);
    }
    const originalUrl = xEquivalentUrl(url);
    const response = error instanceof UpstreamError && [404, 410].includes(error.status)
      ? previewResponse(missingPreview(target, originalUrl), url.href, originalUrl, target.guest)
      : errorResponse(error);
    return request.method === "HEAD" ? new Response(null, response) : response;
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
