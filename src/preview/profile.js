import {
  cleanLocation,
  limitNewlines,
  EMOJI,
  emspace,
  formatDate,
  formatPostText,
  formatTextWithEntities,
  linkedText,
  userBadges,
} from "./format.js";

import {affiliationHandles} from "../twitter/normalize.js";

function hasValue(value) {
  return value !== undefined && value !== null && value !== "";
}

function formatProfileCount(value) {
  if (!hasValue(value)) return null;
  const count = Number(value);
  return Number.isFinite(count)
    ? new Intl.NumberFormat("en", { maximumFractionDigits: 0 }).format(count)
    : null;
}

function profileStats(user, component) {
  const stats = user?.stats ?? {};
  const following = user?.friends_count ?? stats.following;
  const followers = user?.followers_count ?? stats.followers?.count;
  const posts = user?.statuses_count ?? stats.posts;
  const values = [];
  const formattedFollowing = formatProfileCount(following);
  const formattedFollowers = formatProfileCount(followers);
  const formattedPosts = formatProfileCount(posts);
  const username = user?.screen_name ?? user?.username;
  const profile = component && /^[A-Za-z0-9_]{1,15}$/.test(username ?? "") ? "https://x.com/" + username : null;
  if (formattedFollowing !== null) {
    values.push(linkedText(`**${formattedFollowing}** Following`, profile && profile + "/following"));
  }
  if (formattedFollowers !== null) {
    values.push(linkedText(`**${formattedFollowers}** Followers`, profile && profile + "/followers"));
  }
  if (!component && formattedPosts !== null) values.push(`**${formattedPosts}** Tweets`);
  return values;
}

function profileActivity(user) {
  const tweets = user.statuses_count ?? user.stats?.posts;
  const likes = user.favourites_count ?? user.favorites_count ?? user.stats?.likes;
  const tweetTotal = formatProfileCount(tweets);
  const likeTotal = formatProfileCount(likes);
  const days = (Date.now() - new Date(user.created_at ?? NaN).getTime()) / 86_400_000;
  const rate = tweetTotal !== null && days >= 1 ? ` (~${Math.round(Number(tweets) / days)}/d)` : "";
  return [
    tweetTotal !== null ? tweetTotal + " tweets" + rate : "",
    likeTotal !== null ? likeTotal + " likes" : "",
  ].filter(Boolean).join(", ");
}

/*//////////////////////////////////////////////////////////////////////*/

function externalWebsite(user, component) {
  const entity = user?.entities?.url?.urls?.[0];
  const website = entity?.unwound_url ?? entity?.expanded_url ?? user?.url;
  const value = user?.resolved_links?.[website] ?? website;
  if (!hasValue(value)) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return `${EMOJI.link} ${component ? url.href : `[${url.hostname}](${url.href})`}`;
  } catch {
    return null;
  }
}

function highlightedLabel(user) {
  const label = user?.highlighted_label ?? user?.highlightedLabel;
  const description = label?.description;
  if (!hasValue(description)) return null;

  const source = label?.url?.unwound_url ?? label?.url?.expanded_url ?? label?.url?.url ?? label?.url;
  const value = user?.resolved_links?.[source] ?? source;
  if (typeof value !== "string") return String(description);
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return String(description);
    return `[${String(description)}](${url.href})`;
  } catch {
    return String(description);
  }
}

function joinDate(value, username) {
  const date = formatDate(value, { month: "long", year: "numeric" });
  if (!date) return null;
  const label = "Joined " + date;
  const url =
    username && /^[A-Za-z0-9_]{1,15}$/.test(username)
      ? "https://x.com/" + username + "/about"
      : null;
  return `${EMOJI.joinDate} ${linkedText(label, url)}`;
}

function tweetText(tweet) {
  return formatPostText(tweet);
}

function isAutomatedLabel(user) {
  const label = user?.highlighted_label ?? user?.highlightedLabel;
  return /automated|bot/i.test(String(label?.description ?? ""));
}

function xProfileHandle(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (!["x.com", "www.x.com", "twitter.com", "www.twitter.com"].includes(url.hostname)) {
      return null;
    }
    const handle = url.pathname.split("/").filter(Boolean)[0];
    return handle && /^[A-Za-z0-9_]{1,15}$/.test(handle) ? handle : null;
  } catch {
    return null;
  }
}

/*//////////////////////////////////////////////////////////////////////*/

export function profileBio(user) {
  const entities = user?.entities?.description ?? user?.misc?.entities?.description;
  return formatTextWithEntities(user?.description, entities, user?.resolved_links);
}

export function workdates({start, end}, now = new Date()) {
  const monthyear = ({year, month}) => month
    ? `${formatDate(Date.UTC(2000, month - 1, 1), {month: "short"})} ${year}` : String(year);
  if (!start) return end ? monthyear(end) : "";
  const period = `${monthyear(start)} - ${end ? monthyear(end) : "Present"}`;
  const last = end ?? {year: now.getUTCFullYear(), month: now.getUTCMonth() + 1};
  if (!start.month || !last.month) return period;
  const total = (last.year - start.year) * 12 + last.month - start.month;
  if (total < 0) return period;
  const years = Math.floor(total / 12);
  const months = total % 12;
  const duration = [years && `${years} yr${years === 1 ? "" : "s"}`,
    (months || !years) && `${Math.max(1, months)} mo${months > 1 ? "s" : ""}`].filter(Boolean).join(" ");
  return `${period} · ${duration}`;
}

export function profileDetails(user, {component = false, bio = profileBio(user)} = {}) {
  if (!user) return "";
  const lines = bio ? [bio] : [];

  const label = isAutomatedLabel(user) ? null : highlightedLabel(user);
  if (label) lines.push(label);

  const metadata = [];
  if (user.professional?.categories?.length) {
    metadata.push(`${EMOJI.professional} ${user.professional.categories.join(", ")}`);
  }
  const location = cleanLocation(user.location);
  if (location) metadata.push(`${EMOJI.location} ${location}`);

  const locked = user.suspension_notice ?? user.locked_notice ?? user.warning;
  if (typeof locked === "string" && locked.trim()) metadata.push(...locked.trim().split("\n"));
  const website = externalWebsite(user, component);
  if (website) metadata.push(website);
  const joined = joinDate(user.created_at, user.screen_name ?? user.username);
  if (joined) metadata.push(joined);

  if (!component) {
    if (user.about?.basedIn) metadata.push(`${EMOJI.location} Based in ${String(user.about.basedIn).trim()}`);
    if (user.about?.source) metadata.push(`Joined via ${String(user.about.source).trim()}`);
    if (Number(user.about?.usernameChanges) > 0) {
      metadata.push(`${Number(user.about.usernameChanges)} username changes`);
    }
    if (user.about?.identityVerified) metadata.push("Identity verified");
  }

  lines.push(...metadata.map((line) => component
    ? limitNewlines(line).split("\n").map((part) => part.trim() ? "-# " + part : "").join("\n") : line));
  const stats = profileStats(user, component);
  if (stats.length) lines.push(stats.join(component ? emspace : " · "));
  const activity = component && profileActivity(user);
  if (activity) lines.push("-# " + activity);
  return lines.join("\n");
}

/*//////////////////////////////////////////////////////////////////////*/

export function profileAutomation(user) {
  if (!isAutomatedLabel(user)) return null;
  const label = user?.highlighted_label ?? user?.highlightedLabel;
  const source = label?.url?.unwound_url ?? label?.url?.expanded_url ?? label?.url?.url ?? label?.url;
  const labelUrl = user?.resolved_links?.[source] ?? source;
  const handle =
    label?.username ??
    label?.screen_name ??
    user?.automation?.username ??
    xProfileHandle(labelUrl);
  if (typeof handle === "string" && /^[A-Za-z0-9_]{1,15}$/.test(handle)) {
    return `${EMOJI.automated} Automated by [@${handle}](https://x.com/${handle})`;
  }
  return `${EMOJI.automated} ${String(label.description)}`;
}

export function profileAffiliation(user) {
  const links = affiliationHandles(user?.affiliations, user?.affiliation, user?.affiliated_with)
    .map((handle) => linkedText("@" + handle, "https://x.com/" + handle));
  if (!links.length) return null;
  const last = links.pop();
  return "Affiliated with " + (links.length ? links.join(", ") + " and " : "") + last;
}

/*//////////////////////////////////////////////////////////////////////*/

export function profileDescription(user, tweets = []) {
  if (!user) return "";
  const username = user.screen_name ?? user.username;
  const name = user.name ?? (username ? `@${username}` : null);
  const lines = [];
  const heading = [name, ...userBadges(user)].filter(hasValue).join(" ");
  if (heading) lines.push(heading);
  if (username && /^[A-Za-z0-9_]{1,15}$/.test(username)) {
    lines.push(`[@${username}](https://x.com/${username})`);
  }
  const details = profileDetails(user);
  if (details) lines.push(details);

  const pinned = tweets.find((tweet) => tweet.pinned || tweet.is_pinned);
  const pinnedText = tweetText(pinned);
  if (pinnedText) lines.push(`-# Pinned · ${pinnedText}`);

  const latest = tweets.find((tweet) => tweet !== pinned && (tweet.id_str || tweet.id));
  const latestText = latest && latest !== pinned ? tweetText(latest) : "";
  if (latestText) lines.push(`-# Latest · ${latestText}`);

  return lines.join("\n");
}

export function profileTitle(user, username, userId) {
  const name = user?.name ?? (username ? `@${username}` : userId ? `twitter user ${userId}` : "twitter profile");
  const handle = user?.screen_name ?? username;
  return handle ? `${name} (@${handle})` : name;
}

export function profileImage(user) {
  const value = user?.profile_image_url_https ?? user?.profile_picture?.url;
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value.replace(/_(?:normal|bigger|mini)(?=\.[a-z]+(?:$|\?))/i, "_400x400"));
    return url.protocol === "https:" && url.hostname === "pbs.twimg.com" ? url.href : null;
  } catch {
    return null;
  }
}

export function profileBanner(user) {
  const value = user?.profile_banner_url ?? user?.banner;
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "pbs.twimg.com" ? url.href : null;
  } catch {
    return null;
  }
}

