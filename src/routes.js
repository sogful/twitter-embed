import routes from "../assets/routes.json" with {type: "json"};
import {translationLanguage} from "./twitter/translations.js";

const X_HOSTS = new Set(routes.xhosts);
const RESERVED_PROFILE_PATHS = new Set(routes.reserved);

export function normalizedUsername(value) {
  if (typeof value !== "string") return null;
  const username = value.replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(username) ? username : null;
}

/*//////////////////////////////////////////////////////////////////////*/

function parseBasicXUrl(url) {
  if (!X_HOSTS.has(url.hostname.toLowerCase())) return null;

  const segments = url.pathname.split("/").filter(Boolean);
  const first = (segments[0] ?? "").toLowerCase();
  const postId = url.searchParams.get("post_id");
  if (postId && /^\d{1,30}$/.test(postId)) return { type: "post", id: postId };

  if (first === "intent" || first === "share") {
    const action = first === "share" ? "tweet" : (segments[1] ?? "").toLowerCase();
    const screenName = normalizedUsername(url.searchParams.get("screen_name"));
    const userId = url.searchParams.get("user_id");

    if (action === "user" || action === "follow") {
      if (screenName) return { type: "profile", username: screenName };
      if (userId && /^\d{1,30}$/.test(userId)) return { type: "profile", userId };
    }

    const intentPostId = url.searchParams.get("tweet_id") ?? url.searchParams.get("in_reply_to");
    if (intentPostId && /^\d{1,30}$/.test(intentPostId)) {
      return { type: "post", id: intentPostId };
    }
    if (["tweet", "retweet", "like", "follow", "user"].includes(action)) {
      const text = url.searchParams.get("text") ?? "";
      const link = url.searchParams.get("url") ?? "";
      return {
        type: "intent",
        action,
        text: action === "tweet" ? [text, link].filter(Boolean).join("\n") : text,
        originalUrl: url.href,
      };
    }
    return null;
  }

  if (first === "i" && segments[1]?.toLowerCase() === "user") {
    const userId = segments[2];
    return userId && /^\d{1,30}$/.test(userId) ? { type: "profile", userId } : null;
  }

  const status = url.pathname.match(/^\/(?:@?[a-z\d_]{1,15}|i\/web)\/(?:status|statuses)\/(\d+)(?:\/|$)/i);
  if (status && /^\d{1,30}$/.test(status[1])) return { type: "post", id: status[1] };

  const username = normalizedUsername(segments[0] ?? "");
  if (username && !RESERVED_PROFILE_PATHS.has(username.toLowerCase())) {
    return { type: "profile", username };
  }
  return null;
}

/*//////////////////////////////////////////////////////////////////////*/

function replySort(url, tab) {
  const sort = url.searchParams.get("sort_replies")?.toLowerCase();
  if (["recency", "recent", "recents"].includes(sort)) return "recency";
  if (["likes", "liked"].includes(sort)) return "likes";
  if (["relevant", "relevancy"].includes(sort)) return "relevance";
  return ["replies", "comments"].some((alias) =>
    alias === tab || url.searchParams.has(alias)) ? "relevance" : null;
}

function timelineTab(tab, url, profile = false) {
  if (profile && (tab === "with_replies" || tab === "replies")) return "replies";
  if (profile && tab === "media") return "media";
  if (tab === "tweets" || tab === "posts" ||
    (!tab && [...url.searchParams.keys()].some((key) => /^(?:tweets|posts)$/i.test(key)))) return "tweets";
  return undefined;
}

function pathLanguage(segment) {
  if (!segment) return null;
  try {
    return translationLanguage(decodeURIComponent(segment));
  } catch {
    return null;
  }
}

function queryLanguage(url) {
  for (const [key, value] of url.searchParams) {
    const language = value === "" && translationLanguage(key);
    if (language) return {key, language};
  }
  return null;
}

function parseXUrl(url) {
  if (!X_HOSTS.has(url.hostname.toLowerCase()) ||
    !["https:", "http:"].includes(url.protocol) || url.username || url.password) return null;

  const [first, second, third, fourth, fifth, ...extra] = url.pathname.split("/").filter(Boolean);
  const section = second?.toLowerCase();
  const tab = fourth?.toLowerCase();
  const basic = parseBasicXUrl(url);
  if (first?.toLowerCase() === "intent" && basic?.type !== "post") return basic ?? {type: "page"};
  if (basic?.type === "post") {
    const suffix = url.pathname.match(/\/status(?:es)?\/\d+\/(.+)/i)?.[1]?.split("/").filter(Boolean) ?? [];
    const statusTab = suffix[0]?.toLowerCase();
    const userTab = {retweets: "retweeters", retweeters: "retweeters", reposts: "retweeters", likes: "likes", favoriters: "likes"};
    if (Object.hasOwn(userTab, statusTab)) return {type: "user-list", id: basic.id, tab: userTab[statusTab]};
    const media = statusTab?.match(/^(?:photos?|media|videos?)(\d+)?$/);
    const known = media || ["replies", "comments"].includes(statusTab);
    const pathlang = pathLanguage(known ? suffix.at(-1) : statusTab);
    if (statusTab && !known && !pathlang) return {type: "page"};
    const language = pathlang ?? queryLanguage(url)?.language;
    const replies = replySort(url, statusTab);
    const number = media?.[1] ?? (/^\d+$/.test(suffix[1] ?? "") ? suffix[1] : undefined);
    return {...basic, ...(media ? {mediaOnly: true, ...(number !== undefined ? {mediaIndex: Number(number)} : {})} : {}),
      ...(replies ? {replies} : {}), ...(language ? {language} : {})};
  }

  if (first?.toLowerCase() === "i") {
    if (section === "spaces" && /^1[a-z0-9]{12,24}$/i.test(third ?? "") &&
      (!tab || tab === "peek") && !fifth) return {type: "space", id: third};
    if (section === "conferences-test" && !third) return {type: "conferences"};
    if (section === "branded_likes_preview" && !third) return {type: "branded-likes"};
    if (section === "user" && basic?.userId && !fifth) {
      if (tab === "bio") return {type: "removed-bio"};
      const feed = timelineTab(tab, url, true);
      if (feed) return {...basic, tab: feed};
    }
    if (section === "chat" && third === "group_join" &&
      /^g\d+$/.test(fourth) && /^[a-z\d_-]{4,128}$/i.test(fifth) && !extra.length) {
      return {type: "chat-invite", id: fourth.slice(1), token: fifth};
    }
    if (section === "xchat_group_join" && /^g\d+$/.test(third) &&
      /^[a-z\d_-]{4,128}$/i.test(fourth) && !fifth) {
      return {type: "chat-invite", id: third.slice(1), token: fourth};
    }
    if (/^\d{1,30}$/.test(third) && !fifth) {
      if (section === "article" && !tab) return {type: "article", id: third};
      const feed = timelineTab(tab, url);
      if (section === "communities" && (!tab || feed || ["about", "members", "moderators", "join", "media"].includes(tab))) {
        return {type: "community", id: third, tab: tab === "join" ? undefined : feed ?? tab};
      }
      if (section === "lists" && (!tab || feed || ["members", "subscribers", "followers"].includes(tab))) {
        return {type: "list", id: third, tab: tab === "followers" ? "subscribers" : feed ?? tab};
      }
    }
  }

  const username = basic?.username;
  if (basic?.type === "profile" && section && first?.toLowerCase() !== "i") {
    if (section === "article" && /^\d{1,30}$/.test(third) && !fourth) return {type: "article", id: third};
    if (section === "about" && !third) return {type: "about-user", username};
    if (section === "bio" && !third) return {type: "removed-bio"};
    if (["followers", "following", "verified_followers"].includes(section) && !third) {
      return {type: "user-list", username, tab: section};
    }
    if (section === "lists" && /^[a-z\d_-]{1,100}$/i.test(third) && !fifth) {
      const feed = timelineTab(tab, url);
      if (!tab || feed || ["members", "subscribers", "followers"].includes(tab)) {
        return {type: "list", username, slug: third, tab: tab === "followers" ? "subscribers" : feed ?? tab};
      }
    }
    const feed = !third && timelineTab(section, url, true);
    return feed ? {...basic, tab: feed} : {type: "page"};
  }
  if (first?.toLowerCase() === "home" && url.searchParams.has("post_id")) return null;
  const feed = basic?.type === "profile" && timelineTab(undefined, url, true);
  return feed ? {...basic, tab: feed} : basic ?? {type: "page"};
}

/*//////////////////////////////////////////////////////////////////////*/

function requestDestination(url) {
  const source = url.pathname === "/" && url.searchParams.get("url");
  const destination = new URL(source || url.href);
  const path = destination.pathname.replace(/(\/[^/]+)\/(?:nitter|guest|anon|anonymous)\/?$/i, "$1");
  const guest = path !== destination.pathname || destination.searchParams.has("nitter") || url.searchParams.has("nitter");
  destination.pathname = path;
  if (guest) destination.searchParams.delete("nitter");
  return {destination, guest};
}

export function resolveTarget(url) {
  try {
    const {destination, guest} = requestDestination(url);
    const target = parseXUrl(destination);
    return target && guest ? {...target, guest} : target;
  } catch {
    return null;
  }
}

export function guestLink(url) {
  return url.replace(/^https?:\/\/(?:www\.|mobile\.)?(?:x\.com(?:\.coolsite\.cv)?|twitter\.com)(?=[/?#)\]>]|$)/i, "https://ruf.st");
}

export function xEquivalentUrl(url, useGuest = false) {
  const {destination, guest} = requestDestination(url);
  destination.protocol = "https:";
  destination.hostname = "x.com";
  destination.port = "";
  destination.username = "";
  destination.password = "";
  for (const key of [...destination.searchParams.keys()]) {
    if (/^(?:src|a|s|t|ref_src|ref_url|utm_.*)$/i.test(key)) destination.searchParams.delete(key);
  }
  const target = parseXUrl(destination);
  if (target?.tab === "tweets") {
    destination.pathname = destination.pathname.replace(/\/(tweets|posts)\/?$/i, "");
    for (const key of [...destination.searchParams.keys()]) {
      if (/^(?:tweets|posts)$/i.test(key)) destination.searchParams.delete(key);
    }
  }
  if (target?.type === "post" && target.language) {
    const segments = destination.pathname.split("/").filter(Boolean);
    if (pathLanguage(segments.at(-1)) === target.language) {
      segments.pop();
      destination.pathname = "/" + segments.join("/");
    }
    const query = queryLanguage(destination);
    if (query) destination.searchParams.delete(query.key);
  }
  if (target?.type === "post" && target.replies) {
    destination.pathname = destination.pathname.replace(/\/(replies|comments)\/?$/i, "");
    destination.searchParams.delete("replies");
    destination.searchParams.delete("comments");
    if (target.replies === "relevance") destination.searchParams.delete("sort_replies");
    else destination.searchParams.set("sort_replies", target.replies);
  }
  return useGuest && guest ? guestLink(destination.href) : destination.href;
}

