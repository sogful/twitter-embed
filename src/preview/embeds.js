import {
  EMOJI,
  cleanLocation,
  displayedPostText,
  decodeEntities,
  displayedTweet,
  emspace,
  formatCount,
  formatDate,
  formatPostText,
  formatTextWithEntities,
  hasMediaWarning,
  isPartialPost,
  limitNewlines,
  linkedText,
  literalMarkdown,
  postImage,
  squareLinkCard,
  userBadges,
} from "./format.js";
import {
  profileAffiliation,
  profileAutomation,
  profileBanner,
  profileBio,
  profileDetails,
  profileImage,
  workdates,
} from "./profile.js";
import {guestLink} from "../routes.js";
import {spaceSummary} from "../twitter/spaces.js";
import {MAX_MEDIA_ITEMS, postMedia, postMediaUnavailable, safeLink, safeMediaUrl, selectedPostMedia} from "../media/postmedia.js";
import {articletext} from "./articletext.js";

export const MAX_PAYLOAD_BYTES = 3_000;
const MAX_COMPONENTS = 40;
export const timelineMediaLimit = 6;

function safeSpotlightMediaUrl(value) {
  const url = safeLink(value);
  if (!url) return null;
  const parsed = new URL(url);
  return ["pbs.twimg.com", "message.style"].includes(parsed.hostname) ? url : null;
}

function neutralizeMentions(value) {
  return String(value ?? "")
    .replace(/@(everyone|here)\b/gi, "@\u200b$1")
    .replace(/<(?=[@#])/g, "\\<");
}

export function markdownLabel(value) {
  return decodeEntities(value).replace(/([\\`*_{}\[\]()#+\-.!|~])/g, "\\$1");
}

/*//////////////////////////////////////////////////////////////////////*/

export function textDisplay(content) {
  return { type: 10, content: neutralizeMentions(limitNewlines(content)) };
}

export function section(content, imageUrl, imageDescription, spoiler = false) {
  return sectionwith(content, safeLink(imageUrl) && {
    type: 11,
    media: {url: imageUrl},
    ...(imageDescription ? {description: imageDescription} : {}),
    ...(spoiler ? {spoiler} : {}),
  });
}

export function sectionwith(content, accessory) {
  const text = textDisplay(content);
  return accessory ? {type: 9, components: [text], accessory} : text;
}

const gallerylimit = 9;

export function mediaGallery(urls, description, spoiler = false, gifOrigin) {
  const items = [...new Set(urls.map((url) => safeMediaUrl(url, gifOrigin)).filter(Boolean))]
    .slice(0, gallerylimit)
    .map((url) => ({media: {url}, ...(description ? {description} : {}), ...(spoiler ? {spoiler} : {})}));
  return items.length ? { type: 12, items } : null;
}

function mediagalleries(urls, spoiler, giforigin) {
  const unique = [...new Set(urls.map((url) => safeMediaUrl(url, giforigin)).filter(Boolean))];
  return [
    mediaGallery(unique.slice(0, gallerylimit), undefined, spoiler, giforigin),
    mediaGallery(unique.slice(gallerylimit, MAX_MEDIA_ITEMS), undefined, spoiler, giforigin),
  ];
}

export function linkButton(label, url, emoji) {
  const safeUrl = safeLink(url);
  if (!safeUrl) return null;
  return {
    type: 2,
    style: 5,
    url: safeUrl,
    label,
    ...(emoji ? { emoji } : {}),
  };
}

export function actionRow(buttons) {
  const validButtons = buttons.filter(Boolean);
  return validButtons.length ? { type: 1, components: validButtons } : null;
}

export function separator() {
  return { type: 14, divider: true, spacing: 1 };
}

/*//////////////////////////////////////////////////////////////////////*/

export function postMediaOnlyEmbed(tweet, index, gifOrigin) {
  const shown = displayedTweet(tweet);
  const urls = [...new Set(selectedPostMedia(shown, index, gifOrigin)
    .map((url) => safeMediaUrl(url, gifOrigin)).filter(Boolean))];
  const spoiler = hasMediaWarning(shown);
  if (urls.length === 1 && !spoiler) return {url: urls[0]};
  return {componentEmbed: serializePayload(mediagalleries(urls, spoiler, gifOrigin), null)};
}

function profilePostComponents(tweets, options) {
  if (!Array.isArray(tweets)) return [];
  const pinned = tweets.find((tweet) => tweet.pinned || tweet.is_pinned);
  const recent = tweets.filter((tweet) => tweet !== pinned && (tweet.id_str || tweet.id)).slice(0, 2);
  const components = [];
  if (pinned) {
    components.push(compactPost(pinned, {heading: `${EMOJI.pinned} Pinned`, requireBody: true, ...options}));
  }
  components.push(...recent.map((tweet) => compactPost(tweet, {requireBody: true, ...options})));
  return components.filter(Boolean);
}

function profileSpotlights(profile) {
  const components = [];
  const location = profile?.locationSpotlight;
  if (location && typeof location === "object") {
    const lines = ["**Location**"];
    const url = safeLink(location.url ?? location.website);
    const configuredAddress = typeof location.address === "string" ? location.address : "";
    const address = cleanLocation(configuredAddress);
    if (url) lines.push(`-# ${url}`);
    if (address) lines.push(smallText(address));
    else if (configuredAddress.includes("\u{1d159}")) {
      const rows = /[\r\n\u2028\u2029]/.test(configuredAddress) ? 2 : 1;
      lines.push(smallText(Array(rows).fill("\u{1d159}").join("\n")));
    }
    const status = typeof location.status === "string" ? location.status.trim() : "";
    const hours = typeof location.hours === "string" ? location.hours.trim() : "";
    if (status || hours) {
      lines.push(`-# ${status ? `**${status}**` : ""}${status && hours ? " · " : ""}${hours}`);
    }
    const image = safeSpotlightMediaUrl(location.imageUrl ?? location.image);
    if (url || configuredAddress || status || hours || image) {
      components.push(section(lines.join("\n"), image));
    }
  }

  const communities = Array.isArray(profile?.communities) ? profile.communities : [];
  for (const community of communities) {
    if (!community || typeof community !== "object") continue;
    const name = typeof community.name === "string" ? community.name.trim() : "";
    if (!name) continue;
    const lines = [`**${markdownLabel(name)}**`];
    if (community === communities[0]) lines.unshift("**Communities**");
    if (typeof community.description === "string" && community.description.trim()) {
      lines.push(`-# ${community.description.trim()}`);
    }
    const members = formatCount(community.members ?? community.memberCount);
    if (members) lines.push(`-# **${members}** members`);
    components.push(
      section(
        lines.join("\n"),
        safeMediaUrl(community.bannerUrl ?? community.banner),
      ),
    );
  }
  return components;
}

function workcards(user) {
  return (user?.work_experience ?? []).map((role) => {
    const details = [role.company, role.employment, role.location].filter(Boolean).map(markdownLabel).join(" · ");
    const lines = [`**${markdownLabel(role.title)}**`, smallText(details), smallText(workdates(role))];
    const image = safeMediaUrl(role.image);
    const thumbnail = image && new URL(image);
    if (thumbnail?.pathname.startsWith("/misc_img/")) thumbnail.searchParams.set("name", "240x240");
    return section(lines.filter(Boolean).join("\n"), thumbnail?.href);
  });
}

/*//////////////////////////////////////////////////////////////////////*/

function countComponents(component) {
  let count = 1;
  for (const child of component.components ?? []) count += countComponents(child);
  if (component.accessory) count += countComponents(component.accessory);
  return count;
}

function textDisplays(component, result = []) {
  if (component.type === 10 && typeof component.content === "string") result.push(component);
  for (const child of component.components ?? []) textDisplays(child, result);
  if (component.accessory) textDisplays(component.accessory, result);
  return result;
}

function serializePayload(components, color, guest = false) {
  const children = components.flat().filter(Boolean);
  const component = {type: 17, components: children};
  if (typeof color === "string" && /^#[\da-f]{6}$/i.test(color)) {
    component.accent_color = Number.parseInt(color.slice(1), 16);
  }
  const media = children.reduce((count, child) => count + (child.type === 12 ? child.items.length : 0), 0);
  if (!children.length || media > MAX_MEDIA_ITEMS || countComponents(component) > MAX_COMPONENTS) return null;
  const rewrite = (key, value) => {
    if (key === "content") return value.replace(/https?:\/\/[^\s<>]+/gi, guestLink);
    return key === "url" ? guestLink(value) : value;
  };
  const json = JSON.stringify({component}, guest ? rewrite : null).replace(/<(?=[!/])/g, "\\u003c");
  return new TextEncoder().encode(json).byteLength <= MAX_PAYLOAD_BYTES ? json : null;
}

export function createPayload(required, optional = [], color, originalUrl, guest = false, footer = [], compact) {
  const components = structuredClone(required.flat().filter(Boolean));
  const ending = structuredClone(footer.filter(Boolean));
  const available = optional.filter(Boolean);
  const render = (extras = []) => serializePayload([...components, ...extras, ...ending], color, guest);
  const complete = render(available);
  if (complete) return complete;
  let serialized = render();
  const texts = components.flatMap((child) => textDisplays(child)).map((display) => ({
    display, original: display.content, limit: Array.from(display.content).length,
  }));
  while (!serialized) {
    const longest = texts.filter(({limit}) => limit > 16)
      .sort((left, right) => right.display.content.length - left.display.content.length)[0];
    if (!longest) break;
    longest.limit = Math.max(16, longest.limit - 120);
    longest.display.content = limitedText(longest.original, longest.limit, originalUrl);
    serialized = render();
  }
  if (serialized) {
    for (let count = available.length; count > 0; count--) {
      const full = render(available.slice(0, count));
      if (full) return full;
      const fitted = compact && fitPayload((limit) => render(compact(limit).slice(0, count)), 70, MAX_PAYLOAD_BYTES);
      if (fitted) return fitted.payload;
    }
  }
  return serialized ?? serializePayload([textDisplay("twitter preview")], color);
}

/*//////////////////////////////////////////////////////////////////////*/

function accountUrl(user, target) {
  const username = user?.screen_name ?? user?.username ?? target.username;
  const userId = target.userId;
  if (/^[A-Za-z0-9_]{1,15}$/.test(username ?? "")) return "https://x.com/" + username;
  return userId ? "https://x.com/i/user/" + userId : "https://x.com/";
}

function profileHeader(user, target) {
  const username = user?.screen_name ?? user?.username ?? target.username;
  const userId = target.userId;
  const profileUrl = accountUrl(user, target);
  const name = user?.name ?? (username ? `@${username}` : userId ? `twitter user ${userId}` : "twitter profile");
  const profileBadgeOrder = [
    EMOJI.verified,
    EMOJI.government,
    EMOJI.business,
    EMOJI.translator,
    EMOJI.translatorModerator,
    EMOJI.globe,
    EMOJI.private,
  ];
  const availableBadges = userBadges(user);
  const badges = profileBadgeOrder.filter((badge) => availableBadges.includes(badge));
  const heading = `### ${markdownLabel(name)}${badges.length ? ` ${badges.join(" ")}` : ""}`;
  const identity = [];
  if (username && /^[A-Za-z0-9_]{1,15}$/.test(username)) {
    const affiliation = profileAffiliation(user);
    identity.push(
      `-# [@${username}](${profileUrl})${affiliation ? ` (${affiliation})` : ""}`,
    );
  }
  identity.push(...accountLabels(user));
  return {heading, identity};
}

export function timelineMediaGallery(tweets, limit = timelineMediaLimit, gifOrigin) {
  const items = new Map();
  for (const tweet of tweets) {
    for (const url of postMedia(tweet, [], {includeFallback: false, compactVideo: true, gifOrigin}).urls) {
      const item = items.get(url) ?? {media: {url}};
      if (hasMediaWarning(tweet)) item.spoiler = true;
      items.set(url, item);
    }
  }
  return items.size ? {type: 12, items: [...items.values()].slice(0, limit)} : null;
}

export function profileComponentEmbed(profile, target, color) {
  const user = profile?.user;
  const banner = safeMediaUrl(profileBanner(user));
  const avatar = safeMediaUrl(profileImage(user));
  const username = user?.screen_name ?? user?.username ?? target.username;
  const bio = profileBio(user);
  const {heading, identity} = profileHeader(user, target);
  const facts = profileDetails(user, {component: true, bio: ""});
  const follow = /^[A-Za-z0-9_]{1,15}$/.test(username ?? "") &&
    linkButton("Follow", "https://x.com/intent/follow?screen_name=" + username);
  const portrait = username ? `@${username}'s profile picture` : undefined;
  const header = (body) => {
    const details = [body, facts].filter(Boolean);
    const content = [heading, ...identity, ...details].join("\n");
    if (!follow) return section(content, avatar, portrait);
    if (!avatar) return sectionwith(content, follow);
    const top = details.length ? [heading, ...identity] : [heading];
    const lower = details.length ? details : identity;
    return [section(top.join("\n"), avatar, portrait), sectionwith(lower.join("\n"), follow)];
  };
  const required = [];

  if (banner && target.tab !== "media") required.push(mediaGallery([banner], username ? `@${username}'s banner` : "Profile banner"));
  const headerIndex = required.push(header(bio)) - 1;
  if (!user && target.username) {
    required.push(textDisplay(`No public profile details were returned for @${target.username}.`));
  }

  const spotlights = profileSpotlights(profile);
  if (spotlights.length) required.push(separator(), ...spotlights);
  if (profile?.timelineUnavailable) {
    const label = target.tab === "media" ? "media" : target.tab === "replies" ? "replies" : "tweets";
    required.push(textDisplay(smallText("Couldn't load " + label + " from twitter.")));
  }
  const posts = profile?.tweets ?? [];
  const account = accountUrl(user, target);
  const more = posts.length && showMore(account + ({media: "/media", replies: "/with_replies"}[target.tab] ?? ""));
  const jobs = workcards(user);
  if (jobs.length) {
    required[headerIndex] = header("");
    const count = jobs.length;
    while (jobs.length) {
      const work = [separator(), ...jobs, jobs.length < count && showMore(account)];
      if (serializePayload([...required, ...work, more], color, target.guest)) {
        required.push(...work);
        break;
      }
      jobs.pop();
    }
    required[headerIndex] = header(bio);
  }
  const render = (media, length) => {
    required[headerIndex] = header(length ? limitedText(bio, length, account) : "");
    return serializePayload([...required, media, more], color, target.guest);
  };
  const biolength = Array.from(bio).length;
  if (target.tab === "media") {
    const gallery = timelineMediaGallery(posts, undefined, target.gifOrigin);
    while (gallery?.items.length) {
      const fitted = fitPayload((length) => render(gallery, length), 0, biolength);
      if (fitted) return fitted.payload;
      gallery.items.pop();
    }
  }
  if (target.tab === "media" || !serializePayload(required, color, target.guest)) {
    return fitPayload((length) => render(null, length), 0, biolength)?.payload ??
      createPayload(required, [], color, account, target.guest, [more]);
  }
  let thread = [];
  for (const options of [
    {maxLength: MAX_PAYLOAD_BYTES, mediaLinks: true}, {mediaLinks: true}, {maxLength: 100}, {maxLength: 70, metrics: "essential"},
    {maxLength: 55, omitAccountLabelsFor: username, metrics: "essential"},
  ]) {
    const previews = profilePostComponents(posts, options);
    thread = previews.length ? [[separator(), previews[0]], ...previews.slice(1)] : [];
    const payload = serializePayload([...required, ...thread, more], color, target.guest);
    if (payload) return payload;
  }
  return createPayload(required, thread, color, account, target.guest, [more]);
}

/*//////////////////////////////////////////////////////////////////////*/

function postUrl(tweet, id = tweet?.id_str ?? tweet?.id) {
  if (!/^\d{1,30}$/.test(String(id))) return null;
  const handle = tweetHandle(tweet);
  return `https://x.com/${handle ?? "i/web"}/status/${id}`;
}

function tweetHandle(tweet) {
  const handle = tweet?.user?.screen_name ?? tweet?.user?.username;
  return /^[A-Za-z0-9_]{1,15}$/.test(handle ?? "") ? handle : null;
}

function postAuthor(tweet) {
  const badges = userBadges(tweet?.user)
    .filter((badge) => badge !== EMOJI.automated && badge !== EMOJI.professional && badge !== EMOJI.parody);
  const name = tweet?.user?.name ?? (tweetHandle(tweet) ? `@${tweetHandle(tweet)}` : "twitter tweet");
  return `**${[markdownLabel(name), ...badges].join(" ")}**`;
}

function postTimestamp(tweet, url, layout = "date-time") {
  const id = String(tweet?.id_str ?? tweet?.id ?? "");
  const snowflake = /^\d{16,20}$/.test(id) ? Number((BigInt(id) >> 22n) + 1288834974657n) : null;
  const provided = new Date(tweet?.created_at ?? NaN);
  const timestamp = Number.isFinite(provided.getTime())
    ? provided : snowflake && snowflake <= Date.now() + 86_400_000 ? snowflake : null;
  const sameYear = timestamp != null && new Date(timestamp).getUTCFullYear() === new Date().getUTCFullYear();
  const date = formatDate(timestamp, {month: "short", day: "numeric", ...(layout !== "date" || !sameYear ? {year: "numeric"} : {})});
  const time = formatDate(timestamp, {hour: "numeric", minute: "2-digit"});
  const label = date && time ? {"time-date": `${time} · ${date}`, "date-time": `${date} ${time}`, date}[layout] : "View tweet";
  return url ? linkedText(label, url) : date && time ? label : "";
}

export function smallText(value) {
  return value ? limitNewlines(value).split("\n").map((line) => line.trim() ? `-# ${line}` : "").join("\n") : "";
}

export function showMore(url) {
  return url ? textDisplay(smallText(linkedText("Show more", url))) : null;
}

function affiliationText(user) {
  const affiliation = profileAffiliation(user);
  return affiliation ? ` (affiliated with ${affiliation.slice("Affiliated with ".length)})` : "";
}

function archiveSuggestion(url) {
  const target = safeLink(url);
  if (!target) return "";
  const page = new URL(target);
  page.hostname = "x.com";
  page.hash = "";
  for (const param of [...page.searchParams.keys()]) {
    if (!["post_id", "tweet_id", "user_id", "screen_name"].includes(param)) page.searchParams.delete(param);
  }
  const links = [
    linkedText("Wayback Machine", "https://web.archive.org/web/*/" + page.href),
    linkedText("Archive.is", "https://archive.is/" + page.href),
    linkedText("Ghost Archive", "https://ghostarchive.org/search?term=" + encodeURIComponent(page.href)),
  ];
  return "You could try checking: " + links.join(" | ");
}

export function archiveText(resource, url) {
  const suggestion = archiveSuggestion(url);
  return suggestion ? smallText("This " + resource + " is unavailable. " + suggestion) : "";
}

function postTombstone(tweet, url) {
  if (tweet.notice?.kind === "private") {
    const message = [literalMarkdown(tweet.notice.text), archiveSuggestion(url)].filter(Boolean).join(" ");
    return [textDisplay(smallText(message))];
  }
  const notice = postNotice(tweet);
  if (!url) return [notice];
  const archived = textDisplay(archiveText("tweet", url));
  return tweet.notice?.kind === "unavailable" || !tweet.notice ? [archived] : [notice, archived];
}

function postNotice(tweet) {
  const {kind, text, url} = tweet?.notice ?? {};
  const message = text || (tweet?.__typename === "TweetTombstone" ? "This tweet is unavailable." : "");
  if (!message) return null;
  if (kind === "age-restricted") {
    return textDisplay(smallText(EMOJI.info + " (" + literalMarkdown(message) + ")"));
  }
  const notice = smallText(`(${literalMarkdown(message)}${url ? " " + linkedText("Learn more", url) : ""})`);
  return textDisplay(kind === "visibility-limited" ? `**${EMOJI.info} Visibility Limited**\n${notice}` : notice);
}

function postDisclosures(tweet) {
  return [
    tweet.labels?.ai_generated && smallText(EMOJI.ai + " Made with AI"),
    tweet.labels?.paid_partnership && smallText(EMOJI.paid + " Paid partnership"),
  ].filter(Boolean).join("\n");
}

function repostText(tweet) {
  const handle = tweet.retweeting || tweet.manual_retweet ? tweetHandle(tweet) : null;
  return /^[A-Za-z0-9_]{1,15}$/.test(handle ?? "")
    ? `${EMOJI.retweets} ${linkedText("@" + handle, "https://x.com/" + handle)} retweeted` : "";
}

function communityLabel(tweet) {
  const name = typeof tweet?.community_name === "string" ? tweet.community_name.replace(/\s+/g, " ").trim() : "";
  return name ? smallText(`${EMOJI.users} ${literalMarkdown(decodeEntities(name))}`) : "";
}

function replyContext(tweet) {
  const recipients = tweet.reply_to?.length ? tweet.reply_to : [{screen_name: tweet.in_reply_to_screen_name}];
  const handles = recipients.map(({screen_name}) => screen_name)
    .filter((handle) => typeof handle === "string" && /^[A-Za-z0-9_]{1,15}$/.test(handle));
  const links = handles.slice(0, 2).map((handle) => linkedText("@" + handle, "https://x.com/" + handle));
  if (handles.length > 2) links.push(`${handles.length - 2} other${handles.length === 3 ? "" : "s"}`);
  const context = links.length > 2 ? links.slice(0, -1).join(", ") + " and " + links.at(-1) : links.join(" and ");
  return context ? "Replying to " + context : "";
}

function postBody(tweet, maxLength, url) {
  if (tweet.translation_only) return postTranslationText(tweet, url, maxLength);
  const body = limitedPostText(tweet, formatPostText(tweet), maxLength, url);
  const raw = tweet?.full_text ?? tweet?.text ?? "";
  const visible = Array.from(raw).slice(tweet?.reply_text_start ?? 0, tweet?.text_display_end).join("").normalize();
  const emoji = /\p{Regional_Indicator}{2}|[#*\d]\ufe0f?\u20e3|\p{Extended_Pictographic}\ufe0f?\p{Emoji_Modifier}?(?:\u200d\p{Extended_Pictographic}\ufe0f?\p{Emoji_Modifier}?)*/gu;
  const weighted = Array.from(visible.replace(/https?:\/\/[^\s<>]+/gi, " ".repeat(23)).replace(emoji, "  "))
    .reduce((length, character) => length + (/[\u0000-\u10ff\u2000-\u200d\u2010-\u201f\u2032-\u2037]/u.test(character) ? 1 : 2), 0);
  return weighted > 280 ? smallText(body) : body;
}

function articleUrl(article, fallbackUrl) {
  return safeLink(article?.url) ?? (/^\d{1,30}$/.test(String(article?.id)) ? "https://x.com/i/article/" + article.id : fallbackUrl);
}

function limitedPostText(tweet, text, length, url) {
  const body = limitedText(text, length, url);
  if (body !== text || !isPartialPost(tweet)) return body;
  const content = text.replace(/(?:…|\\?\.\\?\.\\?\.)$/, "").trimEnd();
  const destination = safeLink(url);
  return content + "…" + (destination ? " " + linkedText("Show more", destination) : "");
}

export function limitedText(value, length, originalUrl) {
  const characters = Array.from(String(value ?? ""));
  if (characters.length <= length) return characters.join("");
  const head = characters.slice(0, length - 1).join("");
  const dangling = head.match(/(?:\[[^\]\n]*|\[[^\]\n]+\]\([^\)\n]*|<a?:[^>\n]*)$/);
  const partialUrl = /^[^\s<>()\u3164]$/.test(characters[length - 1] ?? "")
    ? head.match(/https?:\/\/[^\s<>()\u3164]*$/i) : null;
  const cutoff = Math.min(dangling?.index ?? head.length, partialUrl?.index ?? head.length);
  const content = head.slice(0, cutoff).trimEnd().replace(/\\+$/, "");
  const url = safeLink(originalUrl);
  return url ? content + "… " + linkedText("Show more", url) : content;
}

function postViews(tweet) {
  return tweet?.view_count ?? tweet?.views?.count ?? tweet?.stats?.views;
}

/*//////////////////////////////////////////////////////////////////////*/

function postMetrics(tweet, includeViews, style) {
  const id = tweet?.id_str ?? tweet?.id;
  const intent = /^\d{1,30}$/.test(String(id)) ? "https://x.com/intent/" : "";
  const values = [
    ["reply", EMOJI.replies, EMOJI.repliesDisabled, tweet?.reply_count ?? tweet?.stats?.replies, "Reply", "tweet?in_reply_to="],
    ["retweet", EMOJI.retweets, EMOJI.retweetsDisabled, tweet?.retweet_count ?? tweet?.stats?.retweets, "Retweet", "retweet?tweet_id="],
    ["like", EMOJI.likes, EMOJI.likesDisabled, tweet?.favorite_count ?? tweet?.stats?.likes, "Like", "like?tweet_id="],
  ];
  if (style !== "essential") {
    if (includeViews) values.push(["views", EMOJI.views, null, postViews(tweet)]);
    values.push(["bookmark", EMOJI.bookmark, EMOJI.bookmarkDisabled, tweet?.bookmark_count ?? tweet?.stats?.bookmarks, "Bookmark"]);
  }
  return values.map(([action, emoji, disabled, value, label, path]) => {
    const locked = tweet?.restricted_actions?.includes(action);
    if (style === "restricted" && !locked) return "";
    const count = formatCount(value) ?? label;
    if (count == null) return "";
    if (locked) return `${disabled ?? emoji} ${count}`;
    const url = intent && path ? intent + path + id : null;
    return `${emoji} ${linkedText(count, url)}`;
  }).filter(Boolean)
    .join(emspace);
}

function compactMedia(tweet) {
  if (hasMediaWarning(tweet)) return "";
  const urls = postMedia(tweet).urls.slice(0, 4);
  const labels = urls.map((url) => new URL(url).hostname === "video.twimg.com" ? "Video" : "Photo");
  const links = urls.map((url, index) => {
    const label = labels[index];
    const number = labels.filter((value) => value === label).length > 1
      ? ` ${labels.slice(0, index + 1).filter((value) => value === label).length}`
      : "";
    return `[${label}${number}](${url.replaceAll("(", "%28").replaceAll(")", "%29")})`;
  });
  return links.length ? `-# ${EMOJI.media} ${links.join(" · ")}` : "";
}

function accountLabels(user) {
  const label = {
    parody: `${EMOJI.parody} Parody account`,
    commentary: "Commentary account",
    fan: "Fan account",
  }[user?.account_label ?? (user?.parody === true ? "parody" : "")];
  return [
    profileAutomation(user),
    label,
  ].filter(Boolean).map(smallText);
}

export function compactPost(tweet, {
  heading, metrics = true, mediaLinks = false, maxLength = 180, thumbnail = true, subtext = true, requireBody = false, quoted = false,
  omitAccountLabelsFor,
} = {}) {
  const shown = displayedTweet(tweet);
  if (shown?.__typename === "TweetTombstone") {
    return textDisplay(postTombstone(shown, postUrl(shown)).map(({content}) => content).join("\n"));
  }
  const handle = tweetHandle(shown);
  const date = postTimestamp(shown, postUrl(shown));
  const username = handle ? " " + linkedText("@" + handle, "https://x.com/" + handle) : "";
  const identity = `${quoted ? EMOJI.retweets + " " : ""}${postAuthor(shown)}${username}${affiliationText(shown.user)}`;
  const caption = [identity, date].filter(Boolean).join(" · ");
  const text = formatPostText(shown) || (!quoted && shown.article?.title
    ? linkedText(shown.article.title, articleUrl(shown.article, postUrl(shown))) : "");
  const body = limitedPostText(shown, text, maxLength, postUrl(shown));
  if (requireBody && text && body !== text) {
    const visible = body.replace(/… \[Show more\]\([^)]+\)$/, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
    const words = visible.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
    if (words < 3 && Array.from(visible.trim()).length < 18) return null;
  }
  const content = [
    smallText(heading), smallText(repostText(tweet)), communityLabel(shown), smallText(caption),
    smallText(replyContext(shown)),
    ...(handle && handle.toLowerCase() === omitAccountLabelsFor?.toLowerCase() ? [] : accountLabels(shown?.user)),
    postNotice(shown)?.content,
    subtext ? smallText(body) : body,
    postDisclosures(shown),
    mediaLinks ? compactMedia(shown) : "",
    postMediaUnavailable(shown) ? archiveText("media", postUrl(shown)) : "",
    metrics ? smallText(postMetrics(shown, true, metrics)) : "",
  ].filter(Boolean).join("\n");
  const image = thumbnail ? safeMediaUrl(postImage({...shown, quoting: null}, true)) : null;
  return section(content, image, undefined, hasMediaWarning(shown));
}

/*//////////////////////////////////////////////////////////////////////*/

function translationText(translation, resolved, originalUrl, length = 350) {
  if (!translation?.text) return "";
  const language = translation.language ? ` to ${markdownLabel(translation.language)}` : "";
  const emoji = !translation.provider || /^grok$/i.test(translation.provider) ? EMOJI.grok : EMOJI.globe;
  return smallText(
    `${emoji} Translated${language}\n${limitedText(formatTextWithEntities(translation.text, translation.entities, translation.resolved_links ?? resolved, true), length, originalUrl)}`,
  );
}

function postTranslationText(tweet, url, length) {
  const name = tweet.translation_unavailable;
  return translationText(tweet.translation, tweet.resolved_links, url, length) ||
    (name && smallText("Translation to " + markdownLabel(name) + " is unavailable."));
}

function postMediaTags(tweet) {
  const tags = (tweet?.media_tags ?? []).slice(0, 10).map((user) => {
    const handle = tweetHandle({user});
    const name = user.name ?? handle;
    return handle && name ? linkedText(name, "https://x.com/" + handle) : markdownLabel(name);
  }).filter(Boolean);
  return tags.length ? textDisplay(smallText(`${EMOJI.user} ${tags.join(", ")}`)) : null;
}

function linkCard(tweet, limit = 280) {
  if (tweet.space?.id) {
    const space = tweet.space;
    const host = space.creator_results?.result?.core?.name;
    const title = linkedText(space.title, "https://x.com/i/spaces/" + space.id);
    return [textDisplay([
      host && smallText(`**${literalMarkdown(decodeEntities(host))}**`),
      `**${title}**`,
      spaceSummary(space).details,
    ].filter(Boolean).join("\n"))];
  }
  const card = tweet?.card_details;
  if (!card?.title) return [];
  const url = safeLink(tweet.resolved_links?.[card.destination] ?? card.destination);
  const title = url ? linkedText(decodeEntities(card.title), url) : markdownLabel(card.title);
  const image = safeMediaUrl(card.image);
  const artwork = image ? new URL(image) : null;
  if (artwork?.hostname === "pbs.twimg.com" && artwork.pathname.startsWith("/card_img/")) {
    artwork.searchParams.set("name", squareLinkCard(card) ? "144x144_2" : "small");
  }
  const domain = url ? new URL(url).hostname.replace(/^www\./, "") : "";
  if (artwork && squareLinkCard(card)) {
    const description = decodeEntities(card.description).replace(/\s+/g, " ").trim();
    const excerpt = limitedText(description, limit);
    const label = excerpt === description ? excerpt : excerpt + "…";
    return [section([smallText(domain), title, label && smallText(linkedText(label, url))].filter(Boolean).join("\n"),
      artwork.href, undefined, hasMediaWarning(tweet))];
  }
  return [
    artwork && mediaGallery([artwork.href], undefined, hasMediaWarning(tweet)),
    textDisplay(smallText([domain, title].filter(Boolean).join("\n"))),
  ].filter(Boolean);
}

export function articleComponents(article, fallbackUrl, spoiler = false, limit = 220, tweet) {
  const url = articleUrl(article, fallbackUrl);
  const name = decodeEntities(article.title).replace(/\s*\n\s*/g, " ");
  const link = url ? linkedText(name, url) : "";
  const destination = link.lastIndexOf("](");
  const title = link ? link.slice(0, destination).replace(/[`*_~|<>]/g, "\\$&") + link.slice(destination) : literalMarkdown(name);
  const body = articletext(article, limit, url);
  const handle = tweetHandle(tweet);
  const byline = tweet && [
    tweet.user && postAuthor(tweet),
    smallText([
      handle && linkedText("@" + handle, "https://x.com/" + handle),
      postTimestamp(tweet, postUrl(tweet), "date"),
    ].filter(Boolean).join(" · ")),
  ].filter(Boolean).join("\n");
  return [
    mediaGallery([article.image], undefined, spoiler),
    textDisplay(smallText(EMOJI.twitter + " Article") + "\n### " + title),
    byline && section(byline, safeMediaUrl(profileImage(tweet.user))),
    tweet && textDisplay(smallText(postMetrics(tweet, true))),
    body && tweet && separator(),
    body && textDisplay(body),
  ].filter(Boolean);
}

function quotePreview(tweet, maxLength, playable, gifOrigin) {
  const quoted = tweet?.quoting;
  if (!quoted) return [];
  if (quoted.__typename === "TweetTombstone") return postTombstone(quoted, postUrl(quoted));
  const spoiler = hasMediaWarning(quoted);
  const card = quoted.article?.title
    ? articleComponents(quoted.article, postUrl(quoted), spoiler, maxLength)
    : linkCard(quoted, maxLength);
  const media = postMedia(quoted, card, {gifOrigin});
  const video = media.urls.find((url) => {
    const source = new URL(url);
    return source.hostname === "video.twimg.com" || /\.gif$/i.test(source.pathname) || source.origin === gifOrigin;
  });
  const gallery = playable && video ? mediaGallery([video], undefined, spoiler, gifOrigin) : null;
  const watch = gallery || spoiler ? null : video ?? media.watch[0];
  return [
    compactPost(quoted, {metrics: quoted.restricted_actions?.length ? "restricted" : false, maxLength, thumbnail: !gallery, quoted: true}),
    gallery,
    watch && textDisplay(smallText(linkedText("Watch video", watch))),
    postMediaTags(quoted),
    ...card.filter(({type}) => type !== 12),
  ].filter(Boolean);
}

function notePreview(tweet, originalUrl, includeTranslation, maxLength) {
  const note = tweet?.community_note;
  if (!note?.text) return null;
  const title = note.title || "Readers added context they thought people might want to know";
  const url = note.url ?? originalUrl;
  const content = limitedText(formatTextWithEntities(note.text, note.entities, tweet.resolved_links, true), maxLength, url);
  return textDisplay([
    smallText(`${EMOJI.readers} **${markdownLabel(title)}**\n${content}`),
    includeTranslation && translationText(note.translation, tweet.resolved_links, url),
  ].filter(Boolean).join("\n"));
}

/*//////////////////////////////////////////////////////////////////////*/

function postHeader(tweet, maxLength, originalUrl) {
  const handle = tweetHandle(tweet);
  const stock = tweet.stock;
  const poll = tweet.poll?.choices ?? [];
  return [
    communityLabel(tweet),
    postAuthor(tweet),
    handle ? smallText(linkedText("@" + handle, "https://x.com/" + handle) + affiliationText(tweet.user)) : "",
    smallText(replyContext(tweet)),
    ...accountLabels(tweet.user),
    postNotice(tweet)?.content,
    postBody(tweet, maxLength, originalUrl),
    postDisclosures(tweet),
    stock?.symbol
      ? smallText([
          stock.name ? `**${markdownLabel(stock.name)}**` : "",
          [markdownLabel(stock.symbol), stock.price != null ? `**${markdownLabel(stock.price)}**` : "", markdownLabel(stock.change)].filter(Boolean).join(" "),
        ].filter(Boolean).join("\n"))
      : "",
    ...poll.slice(0, 4).map((choice) => {
      const count = formatCount(choice.count);
      return smallText(`• ${markdownLabel(choice.label)}${count && choice.count > 0 ? ` · ${count}` : ""}`);
    }),
    tweet.isEdited || (tweet.edit_control?.edit_tweet_ids?.length ?? 0) > 1 ? `-# ${EMOJI.edit} Edited` : "",
  ].filter(Boolean).join("\n");
}

export function postDetails(tweet, url = postUrl(tweet)) {
  const views = postViews(tweet);
  const count = views == null ? null : new Intl.NumberFormat("en").format(Number(views));
  const location = typeof tweet.location === "string" ? markdownLabel(tweet.location) : "";
  const quotes = tweet.quote_count ?? tweet.stats?.quotes;
  const retweets = tweet.retweet_count ?? tweet.stats?.retweets;
  const dated = [
    postTimestamp(tweet, url, "time-date"),
    url && Number(quotes) > 0 ? linkedText(`${formatCount(quotes)} Quote Tweet${Number(quotes) === 1 ? "" : "s"}`, url + "/quotes") : "",
    url && Number(retweets) > 0 ? linkedText(`${formatCount(retweets)} Retweet${Number(retweets) === 1 ? "" : "s"}`, url + "/retweets") : "",
    count && count !== "NaN" ? count + " Views" : "",
    location,
  ].filter(Boolean).join(" · ");
  const metrics = postMetrics(tweet, false);
  return [
    dated ? textDisplay(smallText(dated)) : null,
    metrics ? separator() : null,
    metrics ? textDisplay(smallText(metrics)) : null,
  ].filter(Boolean);
}

function fullPost(tweet, id, originalUrl, maxLength, mediaLimit, translationLength = 0, translateNote = false, gifOrigin, contextLimit = 280, quoteVideo = true) {
  const shown = displayedTweet(tweet);
  const url = postUrl(tweet, id) ?? safeLink(originalUrl);
  const repost = repostText(tweet);
  if (shown.__typename === "TweetTombstone") {
    return [repost && textDisplay(smallText(repost)), ...postTombstone(shown, postUrl(shown) ?? url)].filter(Boolean);
  }
  const spoiler = hasMediaWarning(shown);
  const article = shown.article?.title;
  const card = article ? articleComponents(shown.article, postUrl(shown) ?? url, spoiler, maxLength, shown) : linkCard(shown, contextLimit);
  const quote = quotePreview(shown, contextLimit, quoteVideo, gifOrigin);
  const reserved = [...card, ...quote].reduce((count, part) => count + (part.type === 12 ? part.items.length : 0), 0);
  const available = Math.min(mediaLimit, MAX_MEDIA_ITEMS - reserved);
  const media = postMedia(shown, card, {gifOrigin});
  const commentary = article ? [postNotice(shown)?.content, postBody(shown, maxLength, postUrl(shown) ?? url), postDisclosures(shown)]
    .filter(Boolean).join("\n") : "";
  return [
    repost && textDisplay(smallText(repost)),
    article ? commentary && textDisplay(commentary)
      : section(postHeader(shown, maxLength, postUrl(shown) ?? url), safeMediaUrl(profileImage(shown.user))),
    translationLength && textDisplay(postTranslationText(shown, postUrl(shown) ?? url, translationLength)),
    ...mediagalleries(media.urls.slice(0, available), spoiler, gifOrigin),
    media.urls.length > available && textDisplay(smallText(linkedText("View all media", postUrl(shown) ?? url))),
    ...media.watch.map((video) => textDisplay(smallText(
      "This video is very long! While Discord can't embed it properly, you can still watch it " + linkedText("here", video),
    ))),
    media.oversized && textDisplay(smallText(linkedText("Watch full video on twitter", postUrl(shown) ?? url))),
    postMediaUnavailable(shown) && textDisplay(archiveText("media", postUrl(shown) ?? url)),
    postMediaTags(shown),
    ...quote,
    ...card,
    notePreview(shown, postUrl(shown) ?? url, translateNote, contextLimit),
    ...(article ? [] : postDetails(shown, postUrl(shown) ?? url)),
  ].filter(Boolean);
}

function fitPayload(build, start, end) {
  let length = start;
  let payload = build(length);
  if (!payload) return null;
  let upper = Math.max(length, end);
  while (length < upper) {
    const middle = Math.ceil((length + upper) / 2);
    const candidate = build(middle);
    if (candidate) {
      payload = candidate;
      length = middle;
    } else {
      upper = middle - 1;
    }
  }
  return {length, payload};
}

export function postComponentEmbed(tweet, id, originalUrl, color, conversation = {}, guest = false, gifOrigin) {
  if (!tweet) return createPayload([textDisplay("This tweet is unavailable on twitter.")], [], color);
  if (tweet.__typename === "TweetTombstone") {
    const publicArticle = tweet.publicArticle;
    if (!publicArticle?.article) return createPayload(postTombstone(tweet, originalUrl), [], color, originalUrl, guest);
    return createPayload([
      postNotice(tweet),
      ...articleComponents(publicArticle.article, originalUrl, true, 1800, publicArticle),
    ], [], color, originalUrl, guest);
  }
  const shown = displayedTweet(tweet);
  const unavailable = postMediaUnavailable(shown);
  if (!tweet.user && !tweet.id_str && !tweet.id && !tweet.created_at) {
    return createPayload(
      [textDisplay(smallText(displayedPostText(tweet) || "This tweet is unavailable on twitter."))],
      [actionRow([linkButton("View tweet", originalUrl)])],
      color,
      originalUrl,
      guest,
    );
  }

  const allreplies = conversation.replies ?? [];
  const allancestors = conversation.ancestors ?? [];
  const replies = allreplies.slice(0, 5);
  const ancestors = allancestors.slice(-(9 - replies.length));
  const threadmore = (previous, following) => (
    previous.length < allancestors.length || following.length < allreplies.length ||
    (conversation.showReplies && Number(shown.reply_count) > following.length)
  ) && showMore(originalUrl);
  const cap = (text) => Math.min(Array.from(text).length, MAX_PAYLOAD_BYTES);
  const bodyLength = Math.max(cap(displayedPostText(shown)), cap(shown.article?.text || shown.article?.preview || ""));
  const translationLength = shown.translation_only ? 0 : cap(displayedPostText({...shown, translation_only: true}));
  const fitTranslations = (build, body) => {
    const translated = translationLength
      ? fitPayload((length) => build(body.length, length), Math.min(30, translationLength), translationLength) : null;
    const payload = translated?.payload ?? body.payload;
    return shown.community_note?.translation?.text
      ? build(body.length, translated?.length ?? 0, true) ?? payload
      : payload;
  };
  const render = ([media, thumbnail, metrics, video], parents, replies, context) => {
    const compact = (item) => compactPost(item, {maxLength: context, thumbnail, metrics, requireBody: true});
    const previous = parents.map(compact).filter(Boolean);
    const following = replies.map(compact).filter(Boolean);
    return (length, translated = 0, translateNote = false) => serializePayload([
      ...previous,
      ...fullPost(tweet, id, originalUrl, length, unavailable ? Math.max(1, media) : media,
        translated, translateNote, gifOrigin, context, video),
      ...(following.length ? [separator(), ...following] : []),
      threadmore(previous, following),
    ], color, guest);
  };
  const rich = [MAX_MEDIA_ITEMS, true, true, true];
  const contextLimit = Math.max(80, ...[
    ...ancestors.map(displayedPostText), ...replies.map(displayedPostText),
    displayedPostText(shown.quoting), shown.quoting?.article?.text, shown.quoting?.article?.preview,
    shown.card_details?.description, shown.quoting?.card_details?.description, shown.community_note?.text,
  ].filter(Boolean).map(cap));
  const complete = render(rich, ancestors, replies, contextLimit);
  const full = complete(bodyLength);
  if (full) return fitTranslations(complete, {length: bodyLength, payload: full});

  const fit = (layout, parents, replies) => {
    const base = render(layout, parents, replies, 80);
    const body = fitPayload(base, Math.min(bodyLength, 100), bodyLength);
    if (!body) return null;
    const context = fitPayload((size) => render(layout, parents, replies, size)(body.length), 80, contextLimit);
    const expanded = render(layout, parents, replies, context.length);
    return fitTranslations(expanded, {length: body.length, payload: context.payload});
  };
  const layouts = [rich, [MAX_MEDIA_ITEMS, false, true, true],
    ...Array.from({length: MAX_MEDIA_ITEMS + 1}, (_, index) => [MAX_MEDIA_ITEMS - index, false, "essential", true]),
    [0, false, "essential", false]];
  const fitThread = () => {
    for (const layout of layouts) {
      const payload = fit(layout, ancestors, replies);
      if (payload) return payload;
    }
    return null;
  };
  const fitted = fitThread();
  if (fitted) return fitted;
  while (ancestors.length || replies.length) {
    if (ancestors.length) ancestors.shift();
    else replies.pop();
    const payload = fitThread();
    if (payload) return payload;
  }
  return createPayload(fullPost(tweet, id, originalUrl, 100, 0, 0, false, gifOrigin, 80, false), [], color, originalUrl, guest);
}

/*//////////////////////////////////////////////////////////////////////*/

export function intentComponentEmbed(target) {
  const labels = {
    tweet: "Write a tweet",
    retweet: "Retweet",
    like: "Like a tweet",
    follow: "Follow an account",
    user: "View an twitter profile",
  };
  const label = labels[target.action] ?? "Continue on twitter";
  const description = target.text ? `\n${neutralizeMentions(target.text)}` : "";
  return createPayload(
    [sectionwith(`## ${label}${description}`, linkButton("Open on twitter", target.originalUrl))],
    [],
    null,
    target.originalUrl,
    target.guest,
  );
}
