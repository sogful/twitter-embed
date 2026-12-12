import {
  EMOJI,
  formatCount,
  formatDate,
  formatPostText,
  formatTextWithEntities,
  limitNewlines,
  linkedText,
  postImage,
  userBadges,
} from "./format.js";
import {
  profileAffiliation,
  profileAutomation,
  profileBanner,
  profileDetails,
  profileImage,
} from "./profile.js";

const MAX_PAYLOAD_BYTES = 3_000;
const MAX_COMPONENTS = 40;
const MAX_MEDIA_ITEMS = 10;

function safeLink(url) {
  if (typeof url !== "string" || url.length > 2_048) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.href : null;
  } catch {
    return null;
  }
}

function safeMediaUrl(value) {
  const url = safeLink(value);
  if (!url) return null;
  const parsed = new URL(url);
  return ["pbs.twimg.com", "video.twimg.com"].includes(parsed.hostname)
    ? url
    : null;
}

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
  return String(value ?? "").replace(/([\\`*_{}\[\]()#+\-.!|~])/g, "\\$1");
}

export function textDisplay(content) {
  return { type: 10, content: neutralizeMentions(limitNewlines(content)) };
}

export function section(content, imageUrl, imageDescription) {
  if (!safeLink(imageUrl)) return textDisplay(content);
  const component = {
    type: 9,
    components: [textDisplay(content)],
  };
  if (imageUrl) {
    component.accessory = {
      type: 11,
      media: { url: imageUrl },
      ...(imageDescription ? { description: imageDescription } : {}),
    };
  }
  return component;
}

export function mediaGallery(urls, description) {
  const items = [...new Set(urls.map(safeMediaUrl).filter(Boolean))]
    .slice(0, MAX_MEDIA_ITEMS)
    .map((url) => ({media: {url}, ...(description ? {description} : {})}));
  return items.length ? { type: 12, items } : null;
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

function postMediaUrls(tweet, includeCard = true) {
  const urls = [];
  for (const photo of tweet?.photos ?? []) {
    if (photo?.url) urls.push(photo.url);
  }

  const details = [
    ...(tweet?.mediaDetails ?? []),
    ...(tweet?.extended_entities?.media ?? []),
    ...(tweet?.entities?.media ?? []),
  ];
  for (const media of details) {
    if (media.type === "video" || media.type === "animated_gif") {
      const variants = media.video_info?.variants ?? [];
      const mp4 = variants
        .filter((variant) => variant.content_type === "video/mp4")
        .sort((left, right) => (right.bitrate ?? 0) - (left.bitrate ?? 0))[0];
      if (mp4?.url) urls.push(mp4.url);
      else if (media.media_url_https) urls.push(media.media_url_https);
    } else if (media.media_url_https) {
      urls.push(media.media_url_https);
    }
  }

  const videoVariants = tweet?.video?.variants ?? [];
  const bestVideo = videoVariants
    .filter((variant) => variant.type === "video/mp4" || variant.content_type === "video/mp4")
    .sort((left, right) => (right.bitrate ?? 0) - (left.bitrate ?? 0))[0];
  if (bestVideo?.src ?? bestVideo?.url) urls.push(bestVideo.src ?? bestVideo.url);
  else if (tweet?.video?.poster) urls.push(tweet.video.poster);

  const fallback = postImage({...tweet, quoting: null, ...(includeCard ? {} : {card: null, card_details: null})});
  if (!urls.length && fallback) urls.push(fallback);
  return [...new Set(urls.map(safeMediaUrl).filter(Boolean))].slice(0, MAX_MEDIA_ITEMS);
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
    const address =
      typeof location.address === "string" ? location.address.trim() : "";
    if (url) lines.push(`-# ${url}`);
    if (address) lines.push(address);
    const status = typeof location.status === "string" ? location.status.trim() : "";
    const hours = typeof location.hours === "string" ? location.hours.trim() : "";
    if (status || hours) {
      lines.push(`-# ${status ? `**${status}**` : ""}${status && hours ? " · " : ""}${hours}`);
    }
    const image = safeSpotlightMediaUrl(location.imageUrl ?? location.image);
    if (url || address || status || hours || image) {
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

function serializePayload(components, color) {
  const children = components.flat().filter(Boolean);
  const component = {type: 17, components: children};
  if (typeof color === "string" && /^#[\da-f]{6}$/i.test(color)) {
    component.accent_color = Number.parseInt(color.slice(1), 16);
  }
  const media = children.reduce((count, child) => count + (child.type === 12 ? child.items.length : 0), 0);
  if (!children.length || media > MAX_MEDIA_ITEMS || countComponents(component) > MAX_COMPONENTS) return null;
  const json = JSON.stringify({component}).replace(/<(?=[!/])/g, "\\u003c");
  return new TextEncoder().encode(json).byteLength <= MAX_PAYLOAD_BYTES ? json : null;
}

export function createPayload(required, optional = [], color, originalUrl) {
  const components = structuredClone(required.flat().filter(Boolean));
  const extras = optional.filter(Boolean);
  let serialized = serializePayload([...components, ...extras], color);
  while (!serialized && extras.length) {
    extras.pop();
    serialized = serializePayload([...components, ...extras], color);
  }
  const texts = components.flatMap((child) => textDisplays(child)).map((display) => ({
    display, original: display.content, limit: Array.from(display.content).length,
  }));
  while (!serialized) {
    const longest = texts.filter(({limit}) => limit > 16)
      .sort((left, right) => right.display.content.length - left.display.content.length)[0];
    if (!longest) break;
    longest.limit = Math.max(16, longest.limit - 120);
    longest.display.content = limitedText(longest.original, longest.limit, originalUrl);
    serialized = serializePayload(components, color);
  }
  return serialized ?? serializePayload([textDisplay("X preview")], color);
}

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
  const name = user?.name ?? (username ? `@${username}` : userId ? `X user ${userId}` : "X profile");
  const profileBadgeOrder = [
    EMOJI.verified,
    EMOJI.government,
    EMOJI.business,
    EMOJI.translator,
    EMOJI.translatorModerator,
    EMOJI.private,
  ];
  const availableBadges = userBadges(user);
  const badges = profileBadgeOrder.filter((badge) => availableBadges.includes(badge));
  const lines = [`### ${markdownLabel(name)}${badges.length ? ` ${badges.join(" ")}` : ""}`];
  if (username && /^[A-Za-z0-9_]{1,15}$/.test(username)) {
    const affiliation = profileAffiliation(user);
    lines.push(
      `-# [@${username}](${profileUrl})${affiliation ? ` (${affiliation})` : ""}`,
    );
  }
  const automation = profileAutomation(user);
  if (automation) lines.push(`-# ${automation}`);
  if (user?.parody) lines.push(`-# ${EMOJI.parody} Parody account`);
  return lines.join("\n");
}

export function profileComponentEmbed(profile, target, color) {
  const user = profile?.user;
  const banner = safeMediaUrl(profileBanner(user));
  const avatar = safeMediaUrl(profileImage(user));
  const username = user?.screen_name ?? user?.username ?? target.username;
  const header = section(
    [profileHeader(user, target), profileDetails(user, {component: true})].filter(Boolean).join("\n"),
    avatar,
    username ? `@${username}'s profile picture` : undefined,
  );
  const required = [];

  if (banner) required.push(mediaGallery([banner], username ? `@${username}'s banner` : "Profile banner"));
  required.push(header);
  if (!user && target.username) {
    required.push(textDisplay(`No public profile details were returned for @${target.username}.`));
  }

  const optional = [];
  const spotlights = profileSpotlights(profile);
  if (spotlights.length) optional.push([separator(), spotlights[0]], ...spotlights.slice(1));
  const posts = profile?.tweets ?? [];
  let thread = [];
  for (const options of [
    {mediaLinks: true}, {maxLength: 100}, {maxLength: 70, thumbnail: false},
  ]) {
    const previews = profilePostComponents(posts, options);
    thread = previews.length ? [[separator(), previews[0]], ...previews.slice(1)] : [];
    const payload = serializePayload([...required, ...optional, ...thread], color);
    if (payload) return payload;
  }
  return createPayload(required, [...optional, ...thread], color, accountUrl(user, target));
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
  const name = tweet?.user?.name ?? (tweetHandle(tweet) ? `@${tweetHandle(tweet)}` : "X post");
  return `**${[markdownLabel(name), ...badges].join(" ")}**`;
}

function postTimestamp(tweet, url, timeFirst = false) {
  const id = String(tweet?.id_str ?? tweet?.id ?? "");
  const snowflake = /^\d{16,20}$/.test(id) ? Number((BigInt(id) >> 22n) + 1288834974657n) : null;
  const provided = new Date(tweet?.created_at ?? NaN);
  const timestamp = Number.isFinite(provided.getTime())
    ? provided : snowflake && snowflake <= Date.now() + 86_400_000 ? snowflake : null;
  const date = formatDate(timestamp, {month: "short", day: "numeric", year: "numeric"});
  const time = formatDate(timestamp, {hour: "numeric", minute: "2-digit"});
  const label = date && time ? (timeFirst ? `${time} · ${date}` : `${date} ${time}`) : "View post";
  return url ? `[${label}](${url})` : date && time ? label : "";
}

export function smallText(value) {
  return value ? limitNewlines(value).split("\n").map((line) => line.trim() ? `-# ${line}` : "").join("\n") : "";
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
  const url = safeLink(originalUrl)?.replaceAll("(", "%28").replaceAll(")", "%29");
  return url ? content + "… [Show more](" + url + ")" : content;
}

function postViews(tweet) {
  return tweet?.view_count ?? tweet?.views?.count ?? tweet?.stats?.views;
}

function postMetrics(tweet, includeViews, compact = false) {
  const values = [
    [EMOJI.replies, tweet?.reply_count ?? tweet?.stats?.replies],
    [EMOJI.retweets, tweet?.retweet_count ?? tweet?.stats?.retweets],
    [EMOJI.likes, tweet?.favorite_count ?? tweet?.stats?.likes],
    [EMOJI.bookmark, tweet?.bookmark_count ?? tweet?.stats?.bookmarks],
  ];
  if (includeViews) values.splice(3, 0, [EMOJI.views, postViews(tweet)]);
  const displayed = compact ? values.filter(([emoji]) => emoji === EMOJI.views || emoji === EMOJI.bookmark) : values;
  return displayed.map(([emoji, value]) => [emoji, formatCount(value)])
    .filter(([emoji, count]) => emoji && count !== null)
    .map(([emoji, count]) => `${emoji} ${count}`)
    .join("    ");
}

function compactMedia(tweet) {
  const urls = postMediaUrls(tweet).slice(0, 4);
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
  return [
    profileAutomation(user),
    user?.parody ? `${EMOJI.parody} Parody account` : "",
  ].filter(Boolean).map(smallText);
}

export function compactPost(tweet, {
  heading, metrics = true, mediaLinks = false, maxLength = 180, thumbnail = true, subtext = true, requireBody = false,
} = {}) {
  const shown = tweet?.retweeting ?? tweet;
  const handle = tweetHandle(shown);
  const date = postTimestamp(shown, postUrl(shown));
  const caption = [`${postAuthor(shown)}${handle ? ` @${markdownLabel(handle)}` : ""}`, date].filter(Boolean).join(" · ");
  const text = formatPostText(shown);
  const body = limitedText(text, maxLength, postUrl(shown));
  if (requireBody && text && body !== text) {
    const visible = body.replace(/… \[Show more\]\([^)]+\)$/, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
    const words = visible.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
    if (words < 3 && Array.from(visible.trim()).length < 18) return null;
  }
  const repost = tweet?.retweeting && tweet?.user?.name
    ? `${EMOJI.retweets} ${markdownLabel(tweet.user.name)} reposted`
    : "";
  const content = [
    smallText(heading), smallText(repost), smallText(caption), ...accountLabels(shown?.user),
    subtext ? smallText(body) : body,
    mediaLinks ? compactMedia(shown) : "",
    metrics ? smallText(postMetrics(shown, true, metrics === "views-and-bookmarks")) : "",
  ].filter(Boolean).join("\n");
  return section(content, thumbnail ? safeMediaUrl(postImage(shown)) : null);
}

function translationText(translation, resolved, originalUrl) {
  if (!translation?.text) return "";
  const language = translation.language ? ` to ${markdownLabel(translation.language)}` : "";
  return smallText(
    `${EMOJI.grok} Translated${language}\n${limitedText(formatTextWithEntities(translation.text, translation.entities, resolved), 350, originalUrl)}`,
  );
}

function postMediaTags(tweet) {
  const tags = (tweet?.media_tags ?? []).slice(0, 10).map((user) => {
    const handle = tweetHandle({user});
    const name = user.name ?? handle;
    return handle && name ? linkedText(name, "https://x.com/" + handle) : markdownLabel(name);
  }).filter(Boolean);
  return tags.length ? textDisplay(smallText(`${EMOJI.user} ${tags.join(", ")}`)) : null;
}

function linkCard(tweet) {
  const card = tweet?.card_details;
  if (!card?.title) return null;
  const url = safeLink(tweet.resolved_links?.[card.destination] ?? card.destination);
  const title = url ? linkedText(card.title, url) : markdownLabel(card.title);
  const image = safeMediaUrl(card.image);
  const thumbnail = image ? new URL(image) : null;
  if (thumbnail?.hostname === "pbs.twimg.com" && thumbnail.pathname.startsWith("/card_img/")) {
    thumbnail.searchParams.set("name", "small");
  }
  return section(smallText(title), thumbnail?.href);
}

function quotePreview(tweet, mediaLimit) {
  const quoted = tweet?.quoting;
  if (!quoted) return [];
  if (quoted.__typename === "TweetTombstone") {
    return [textDisplay("-# This quoted post is unavailable.")];
  }
  return [
    compactPost(quoted, {metrics: false, thumbnail: false, maxLength: 280}),
    mediaGallery(postMediaUrls(quoted).slice(0, mediaLimit)),
    postMediaTags(quoted),
  ].filter(Boolean);
}

function notePreview(tweet, originalUrl) {
  const note = tweet?.community_note;
  if (!note?.text) return null;
  const title = note.title || "Readers added context they thought people might want to know";
  const url = note.url ?? originalUrl;
  const content = limitedText(formatTextWithEntities(note.text, note.entities, tweet.resolved_links), 450, url);
  return textDisplay([
    smallText(`${EMOJI.readers} **${markdownLabel(title)}**\n${content}`),
    translationText(note.translation, tweet.resolved_links, url),
  ].filter(Boolean).join("\n"));
}

function postHeader(tweet, maxLength, originalUrl) {
  const handle = tweetHandle(tweet);
  const stock = tweet.stock;
  const poll = tweet.poll?.choices ?? [];
  return [
    postAuthor(tweet),
    handle ? `-# @${markdownLabel(handle)}` : "",
    ...accountLabels(tweet.user),
    limitedText(formatPostText(tweet), maxLength, originalUrl),
    translationText(tweet.translation, tweet.resolved_links, originalUrl),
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
    tweet.article?.title ? smallText(`**${markdownLabel(tweet.article.title)}**`) : "",
    tweet.isEdited || (tweet.edit_control?.edit_tweet_ids?.length ?? 0) > 1 ? `-# ${EMOJI.edit} Edited` : "",
    tweet.labels?.ai_generated ? "-# Made with AI" : "",
    tweet.labels?.paid_partnership ? "-# Paid partnership" : "",
  ].filter(Boolean).join("\n");
}

function postDetails(tweet, url) {
  const views = postViews(tweet);
  const count = views == null ? null : new Intl.NumberFormat("en").format(Number(views));
  const location = typeof tweet.location === "string" ? markdownLabel(tweet.location) : "";
  const dated = [postTimestamp(tweet, url, true), count && count !== "NaN" ? `**${count}** Views` : "", location]
    .filter(Boolean).join(" · ");
  const quotes = tweet.quote_count ?? tweet.stats?.quotes;
  const retweets = tweet.retweet_count ?? tweet.stats?.retweets;
  const nonQuoteRetweets = Number(retweets) > 0 ? Math.max(0, Number(retweets) - (Number(quotes) || 0)) : 0;
  const summary = [
    Number(quotes) > 0 ? `**${formatCount(quotes)}** Quote Tweet${Number(quotes) === 1 ? "" : "s"}` : "",
    nonQuoteRetweets > 0 ? `**${formatCount(nonQuoteRetweets)}** Retweet${nonQuoteRetweets === 1 ? "" : "s"}` : "",
  ].filter(Boolean);
  const metrics = postMetrics(tweet, false);
  return [
    dated ? textDisplay(smallText(dated)) : null,
    summary.length ? separator() : null,
    summary.length ? textDisplay(smallText(summary.join("    "))) : null,
    metrics ? separator() : null,
    metrics ? textDisplay(smallText(metrics)) : null,
  ].filter(Boolean);
}

function fullPost(tweet, id, originalUrl, maxLength, mediaLimit) {
  const shown = tweet.retweeting ?? tweet;
  const url = postUrl(tweet, id) ?? safeLink(originalUrl);
  const repost = tweet.retweeting && tweet.user?.name
    ? textDisplay(smallText(`${EMOJI.retweets} ${markdownLabel(tweet.user.name)} reposted`))
    : null;
  const card = linkCard(shown);
  const ownMedia = postMediaUrls(shown, !card).slice(0, mediaLimit);
  const quotedMediaLimit = Math.max(0, Math.min(mediaLimit, MAX_MEDIA_ITEMS - ownMedia.length));
  const details = tweet.retweeting ? {...shown, created_at: tweet.created_at ?? shown.created_at} : tweet;
  return [
    repost,
    section(postHeader(shown, maxLength, postUrl(shown) ?? url), safeMediaUrl(profileImage(shown.user))),
    mediaGallery(ownMedia),
    postMediaTags(shown),
    ...quotePreview(shown, quotedMediaLimit),
    card,
    notePreview(shown, postUrl(shown) ?? url),
    ...postDetails(details, url),
  ].filter(Boolean);
}

export function postComponentEmbed(tweet, id, originalUrl, color, conversation = {}) {
  if (!tweet) return createPayload([textDisplay("This post is unavailable on X.")], [], color);
  if (!tweet.user && !tweet.id_str && !tweet.id && !tweet.created_at) {
    return createPayload(
      [textDisplay(smallText(formatPostText(tweet) || "This post is unavailable on X."))],
      [actionRow([linkButton("View post", originalUrl)])],
      color,
      originalUrl,
    );
  }

  const replies = (conversation.replies ?? []).slice(0, 5);
  const ancestors = (conversation.ancestors ?? []).slice(-(9 - replies.length));
  for (const [maxLength, mediaLimit, contextLimit, thumbnail, metrics] of [
    [1400, 10, 180, true], [850, 4, 90, true], [550, 2, 55, false], [320, 1, 36, false],
    [260, 1, 32, false, "views-and-bookmarks"], [200, 0, 30, false, "views-and-bookmarks"],
  ]) {
    const main = fullPost(tweet, id, originalUrl, maxLength, mediaLimit);
    const compact = (item) => compactPost(item, {maxLength: contextLimit, thumbnail, metrics});
    const context = serializePayload([
      ...ancestors.map(compact), ...main,
      ...(replies.length ? [separator(), ...replies.map(compact)] : []),
    ], color);
    if (context) return context;
  }

  const main = fullPost(tweet, id, originalUrl, 320, 1);
  const compact = (item) => compactPost(item, {maxLength: 36, thumbnail: false});
  const previous = ancestors.map(compact);
  const following = replies.map(compact);
  while (previous.length || following.length) {
    if (previous.length) previous.shift();
    else following.pop();
    const candidate = serializePayload([
      ...previous, ...main, ...(following.length ? [separator(), ...following] : []),
    ], color);
    if (candidate) return candidate;
  }
  const essential = [
    section(postHeader(tweet.retweeting ?? tweet, 320, postUrl(tweet.retweeting ?? tweet) ?? originalUrl),
      safeMediaUrl(profileImage((tweet.retweeting ?? tweet).user))),
    ...postDetails(tweet, postUrl(tweet, id) ?? safeLink(originalUrl)),
  ];
  return serializePayload(main, color) ?? createPayload(essential, [], color, originalUrl);
}
export function intentComponentEmbed(target) {
  const labels = {
    tweet: "Write a post",
    retweet: "Repost",
    like: "Like a post",
    follow: "Follow an account",
    user: "View an X profile",
  };
  const label = labels[target.action] ?? "Continue on X";
  const description = target.text ? `\n${neutralizeMentions(target.text)}` : "";
  return createPayload(
    [textDisplay(`## ${label}${description}`)],
    [actionRow([linkButton("Open X", target.originalUrl)])],
    null,
    target.originalUrl,
  );
}
