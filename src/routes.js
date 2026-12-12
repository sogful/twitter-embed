const X_HOSTS = new Set([
  "x.com",
  "www.x.com",
  "mobile.x.com",
  "twitter.com",
  "www.twitter.com",
  "mobile.twitter.com",
  "x.com.coolsite.cv",
]);
const RESERVED_PROFILE_PATHS = new Set([
  "about",
  "account",
  "compose",
  "explore",
  "home",
  "i",
  "intent",
  "login",
  "logout",
  "messages",
  "notifications",
  "search",
  "settings",
  "share",
  "tos",
  "privacy",
  "download",
]);

export function normalizedUsername(value) {
  if (typeof value !== "string") return null;
  const username = value.replace(/^@/, "");
  return /^[A-Za-z0-9_]{1,15}$/.test(username) ? username : null;
}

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

function replySort(url, tab) {
  const sort = url.searchParams.get("sort_replies")?.toLowerCase();
  if (["recency", "recent", "recents"].includes(sort)) return "recency";
  if (["likes", "liked"].includes(sort)) return "likes";
  if (["relevant", "relevancy"].includes(sort)) return "relevance";
  return ["replies", "comments"].some((alias) =>
    alias === tab || url.searchParams.has(alias)) ? "relevance" : null;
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
    const statusTab = url.pathname.match(/\/status(?:es)?\/\d+\/([^/]+)/i)?.[1]?.toLowerCase();
    const userTab = {retweets: "retweeters", retweeters: "retweeters", reposts: "retweeters", likes: "likes", favoriters: "likes"};
    if (Object.hasOwn(userTab, statusTab)) return {type: "user-list", id: basic.id, tab: userTab[statusTab]};
    if (statusTab && !["photo", "video", "replies", "comments"].includes(statusTab)) return {type: "page"};
    const replies = replySort(url, statusTab);
    return replies ? {...basic, replies} : basic;
  }

  if (first?.toLowerCase() === "i") {
    if (section === "conferences-test" && !third) return {type: "conferences"};
    if (section === "branded_likes_preview" && !third) return {type: "branded-likes"};
    if (section === "user" && basic?.userId && tab === "bio" && !fifth) return {type: "removed-bio"};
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
      if (section === "communities" && (!tab || ["about", "members", "moderators", "join"].includes(tab))) {
        return {type: "community", id: third, tab: tab === "join" ? undefined : tab};
      }
      if (section === "lists" && (!tab || ["members", "subscribers", "followers"].includes(tab))) {
        return {type: "list", id: third, tab: tab === "followers" ? "subscribers" : tab};
      }
    }
  }

  const username = basic?.username;
  if (basic?.type === "profile" && section && first?.toLowerCase() !== "i") {
    if (section === "about" && !third) return {type: "about-user", username};
    if (section === "bio" && !third) return {type: "removed-bio"};
    if (["followers", "following", "verified_followers"].includes(section) && !third) {
      return {type: "user-list", username, tab: section};
    }
    if (section === "lists" && /^[a-z\d_-]{1,100}$/i.test(third) && !fifth &&
      (!tab || ["members", "subscribers", "followers"].includes(tab))) {
      return {type: "list", username, slug: third, tab: tab === "followers" ? "subscribers" : tab};
    }
    return {type: "page"};
  }
  if (first?.toLowerCase() === "home" && url.searchParams.has("post_id")) return null;
  return basic ?? {type: "page"};
}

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
  const target = parseXUrl(destination);
  if (target?.type === "post" && target.replies) {
    destination.pathname = destination.pathname.replace(/\/(replies|comments)\/?$/i, "");
    destination.searchParams.delete("replies");
    destination.searchParams.delete("comments");
    if (target.replies === "relevance") destination.searchParams.delete("sort_replies");
    else destination.searchParams.set("sort_replies", target.replies);
  }
  return useGuest && guest ? guestLink(destination.href) : destination.href;
}

