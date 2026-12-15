import routes from "../../assets/routes.json" with {type: "json"};
import {fillCommunityNames} from "../twitter/communities.js";
import {
  MAX_PAYLOAD_BYTES,
  actionRow,
  archiveText,
  articleComponents,
  compactPost,
  limitedText,
  linkButton,
  markdownLabel,
  mediaGallery,
  section,
  sectionwith,
  separator,
  showMore,
  smallText,
  textDisplay,
  timelineMediaGallery,
} from "./embeds.js";
import {EMOJI, emspace, cleanLocation, decodeEntities, formatCount, formatDate, formatTextWithEntities, hasMediaWarning, linkedText, literalMarkdown, userBadges} from "./format.js";
import {mergeArticle, normalizeAbout, normalizeArticle, normalizeSpotlights, normalizeUser, timelineTweets} from "../twitter/normalize.js";
import {fillPostCounts} from "../twitter/postfallback.js";
import {spaceSummary} from "../twitter/spaces.js";
import {profileImage} from "./profile.js";
import {mediaTimelineTweets} from "../twitter/timelines.js";

const usertabs = routes.usertabs;
const adminbadge = EMOJI.admin1 + EMOJI.admin2;
const modbadge = EMOJI.mod1 + EMOJI.mod2;
const rulebadges = [EMOJI.rule1, EMOJI.rule2, EMOJI.rule3];

const dateformat = new Intl.DateTimeFormat("en", {
  month: "long",
  day: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

function value(input) {
  return typeof input === "string" ? input.trim() : "";
}

function date(value, withtime = false) {
  if (!value) return "";
  const timestamp = /^\d+$/.test(String(value)) ? Number(value) : value;
  const parsed = new Date(timestamp);
  if (!Number.isFinite(parsed.getTime())) return "";
  const parts = Object.fromEntries(dateformat.formatToParts(parsed).map(({type, value}) => [type, value]));
  const label = `${parts.month} ${parts.day}, ${parts.year}`;
  return withtime ? `${label} ${parts.hour}:${parts.minute}:${parts.second} UTC` : label;
}

/*//////////////////////////////////////////////////////////////////////*/

function preview(title, description, image, required, optional = []) {
  return {title, description, image, required, optional};
}

function tweetpreviews(posts, options = {}) {
  return (maxLength) => posts.map((tweet) => compactPost(tweet, {
    metrics: false, requireBody: true, maxLength, ...options, heading: options.heading?.(tweet),
  })).filter(Boolean).map((post, index) => index === 0 ? [separator(), post] : post);
}

function pageheading(depth, title, description, button) {
  return sectionwith(["#".repeat(depth) + " " + markdownLabel(title), description].filter(Boolean).join("\n"), button);
}

export function missingPreview(target, originalUrl) {
  const resource = {
    profile: "account",
    "about-user": "account",
    "user-list": target?.id ? "tweet" : "list",
    post: "tweet",
    list: "list",
    community: "community",
    article: "article",
    space: "Space",
    "chat-invite": "chat invite",
  }[target?.type];
  if (resource && originalUrl) {
    const title = resource[0].toUpperCase() + resource.slice(1) + " unavailable";
    const description = "This " + resource + " is unavailable.";
    return {...preview(title, description, null, [textDisplay(archiveText(resource, originalUrl))]), status: 404};
  }
  const description = "Hmm...this page doesn’t exist. Try searching for something else.";
  return {
    ...preview("Page not found", description, null, [
      textDisplay("-# " + description),
      actionRow([linkButton("Search", "https://x.com/search")]),
    ]),
    status: 404,
  };
}

export function unavailablePreview(target, originalUrl) {
  if (target && target.type !== "page") return missingPreview(target, originalUrl);
  const description = "Couldn't load this embed. This might be a temporary issue so try appending a url parameter like ``?test`` to refresh it.";
  return preview("Oops!", description, null, [textDisplay("**Oops!**\n-# " + description)]);
}

export function metadataPreview(metadata, target, originalUrl) {
  const title = value(metadata?.title);
  if (metadata?.status === 404 || metadata?.status === 410 || /^(?:Page not found|This page doesn[’']t exist)(?:[.!]|\s*(?:[\/|]\s*X)?$)/i.test(title)) {
    return missingPreview(target, originalUrl);
  }
  const description = typeof metadata?.description === "string" ? metadata.description : "";
  if (!title || !description.trim() || /^X(?:\s+-\s+The Everything App)?(?:\s*[/|]\s*X)?$/i.test(title)) return null;
  return preview(title, description, metadata.image, [pageheading(1, title, description)]);
}

function flaggedpage(type) {
  const conferences = type === "conferences";
  const title = conferences ? "Conferences" : "Branded Likes Preview";
  const flag = conferences ? "rweb_conf_dev_enabled" : "branded_like_preview_enabled";
  const description = "You must have the flag " + "``" + flag + "`` set to ``true`` to view this page.";
  const heading = conferences ? `## ${EMOJI.twitter} ` : "# ";
  return preview(title, description, null, [textDisplay(heading + title + "\n" + description)]);
}

async function chatpreview(target, pageMetadata) {
  const data = await pageMetadata();
  if (data?.status === 404 || data?.status === 410) return missingPreview(target, target.originalUrl);

  const title = value(data?.groupName) ||
    value(data?.title).replace(/\s*(?:\/|\||on)\s*X$/i, "").trim();
  const name = title && !/^(?:X(?:\s*-\s*The Everything App)?|Log in|Sign up|Join (?:a |the )?(?:group )?chat)$/i.test(title)
    ? title
    : "Group chat invite";
  const members = formatCount(data?.memberCount);
  const inviter = value(data?.inviter);
  const description = inviter
    ? `${inviter} has invited you to join ${name}`
    : value(data?.description) || value(data?.welcomeMessage) || "Join the group chat on twitter.";
  const lines = [
    `## ${EMOJI.joinchat} ` + markdownLabel(name),
    members !== null && `-# ${members} ${members === "1" ? "member" : "members"}`,
    "-# " + description,
  ].filter(Boolean);
  return preview(name, description, data?.image, [
    sectionwith(lines.join("\n"), linkButton("Join Chat", target.originalUrl)),
  ]);
}

/*//////////////////////////////////////////////////////////////////////*/

function userresult(data) {
  return data?.user?.result ?? data?.user_result_by_screen_name?.result;
}

function usernameHistory(data, user) {
  const accounts = Array.isArray(data?.accounts) ? data.accounts : data?.screen_names ? [data] : [];
  const account = user?.id_str
    ? accounts.find((candidate) => String(candidate?.id_str ?? candidate?.id) === String(user.id_str))
    : accounts.length === 1 ? accounts[0] : null;
  const dated = (input) => typeof input === "string" ? input.match(/^\d{4}-\d{2}-\d{2}(?=T|$)/)?.[0] : undefined;
  const rows = Object.entries(account?.screen_names ?? {}).flatMap(([name, range]) => {
    const first = dated(range?.[0]);
    const last = dated(range?.[1]);
    return /^[A-Za-z0-9_]{1,15}$/.test(name) && first ? [{name, first, last}] : [];
  }).sort((left, right) => left.first.localeCompare(right.first));
  return rows.map(({name, first, last}) => `${name}: ${first}${last && last !== first ? " - " + last : ""}`);
}

async function aboutpreview(target, readQuery, readHistory, readProfile, readContact) {
  const [aboutdata, userdata, spotlightdata, historydata] = await Promise.all([
    readQuery("AboutAccountQuery", {screenName: target.username}),
    readQuery("UserByScreenName", {screen_name: target.username, withSafetyModeUserFields: true}),
    readQuery("ProfileSpotlightsQuery", {screen_name: target.username}),
    readHistory?.(target.username),
  ]);
  const result = userresult(aboutdata);
  const about = normalizeAbout(aboutdata);
  const aboutuser = normalizeUser(result);
  const user = normalizeUser(userresult(userdata)) ?? aboutuser;
  const professional = user?.professional?.id_str ?? aboutuser?.professional?.id_str;

  const published = user?.created_at ?? result?.core?.created_at;
  const publishedDate = date(published, true);
  const profile = publishedDate && user?.id_str && professional ? null : await readProfile?.(target.username);
  const title = `About @${user?.screen_name ?? profile?.screen_name ?? target.username}`;
  const created = publishedDate || (profile?.created_at_precision === "month"
    ? formatDate(profile.created_at, {month: "long", year: "numeric"})
    : date(profile?.created_at, true));
  const location = !about?.basedIn && cleanLocation(profile?.location);
  const changed = date(result?.about_profile?.username_changes?.last_changed_at_msec, true);
  const changes = about?.usernameChanges;
  const lines = [
    created && `${EMOJI.joinDate} Date joined\n-# ${created}`,
    about?.basedIn && `${EMOJI.location} Account based in\n-# ${about.basedIn}`,
    location && `${EMOJI.location} Profile location\n${smallText(literalMarkdown(location))}`,
    changes > 0 && `${EMOJI.mention} ${changes} username ${changes === 1 ? "change" : "changes"}${changed ? "\n-# Last on " + changed : ""}`,
    about?.source && `${EMOJI.globe2} Connected via\n-# ${about.source}`,
  ].filter(Boolean);
  const image = profileImage(user) ?? profileImage(profile);
  const history = usernameHistory(historydata, user?.id_str ? user : profile).slice(0, 30);
  if (!user?.screen_name && !profile?.screen_name && !lines.length && !history.length) return null;
  const {email, phone} = (user?.protected ? null : normalizeSpotlights(spotlightdata).locationSpotlight) ?? {};
  const validemail = (value) => typeof value === "string" && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value);
  const historical = !user?.protected && !validemail(email) ? await readContact?.(target.username) : null;
  const contact = [
    validemail(email) ? email : historical?.found === true && validemail(historical.email) && historical.email,
    /^(?=.*\d)[+\d ().-]{5,40}$/.test(phone ?? "") && phone,
  ].filter(Boolean);
  const optional = [
    history.length && textDisplay(`${EMOJI.history} Username history\n${smallText(history.join("\n"))}`),
    contact.length && textDisplay(`${EMOJI.email} Contact info\n${smallText(contact.map(literalMarkdown).join("\n"))}`),
  ];
  const id = [user?.id_str, result?.rest_id, profile?.id_str].find((id) => /^\d{1,30}$/.test(id ?? ""));
  const professionalid = [professional, profile?.professional?.id_str]
    .find((id) => /^\d{1,30}$/.test(id ?? ""));
  const footer = id ? [textDisplay(`${EMOJI.id} ID: ${id}${professionalid ? "\n-# Professional ID: " + professionalid : ""}`)] : [];
  return {
    ...preview(title, lines.join("\n"), image, [
      section(["## " + markdownLabel(title), ...lines].join("\n"), image),
    ], optional),
    footer,
  };
}

/*//////////////////////////////////////////////////////////////////////*/

function userentries(data, limit = 10) {
  const users = [];
  const seen = new Set();
  const visit = (node) => {
    if (!node || typeof node !== "object" || users.length >= limit) return;
    const entry = node.itemContent ?? node.item_content ?? node;
    const raw = entry.user_results?.result ?? entry.userResult?.result ?? entry.user_result?.result;
    if (raw) {
      const user = normalizeUser(raw);
      const handle = user?.screen_name;
      if (handle && !seen.has(handle.toLowerCase())) {
        seen.add(handle.toLowerCase());
        const role = entry.community_role ?? entry.role ?? node.community_role ?? node.role ??
          raw.community_role ?? raw.community_relationship?.role ?? raw.relationship?.role;
        users.push({user, role});
      }
      return;
    }
    for (const child of Object.values(node)) visit(child);
  };
  visit(data);
  return users;
}

function listusers(title, users, {join, admin, moderators = new Set(), showbio = false, originalUrl} = {}) {
  const entries = users.map(({user, role}) => {
    const username = user.screen_name;
    const name = markdownLabel(value(user.name) || "@" + username);
    const order = value(role?.role ?? role).toLowerCase();
    const badge = order.includes("admin") || username.toLowerCase() === admin?.toLowerCase()
      ? adminbadge
      : order.includes("moderator") || moderators.has(username.toLowerCase()) ? modbadge : "";
    const identity = `**${name}**${badge ? " " + badge : ""}\n-# [@${username}](https://x.com/${username})`;
    const rawbio = value(user.description);
    const bio = formatTextWithEntities(rawbio, user.entities?.description, user.resolved_links);
    const details = limitedText(bio, 75, "https://x.com/" + username);
    return showbio && rawbio ? `${identity}\n${smallText(details)}` : identity;
  });
  const heading = `### ${title}`;
  const required = join
    ? [sectionwith(heading, linkButton("Join Community", join)), entries.length && textDisplay(entries.join("\n"))]
    : [textDisplay([heading, ...entries].join("\n"))];
  return {...preview(title, entries.length ? entries.join("\n") : "No users to display.", null, required),
    footer: entries.length ? [showMore(originalUrl)] : []};
}

/*//////////////////////////////////////////////////////////////////////*/

function banner(data) {
  return data.custom_banner_media_results?.result?.media_info?.original_img_url ??
    data.custom_banner_media?.media_info?.original_img_url ??
    data.default_banner_media_results?.result?.media_info?.original_img_url ??
    data.default_banner_media?.media_info?.original_img_url ??
    data.banner_url;
}

function countlabel(value, singular, url) {
  const count = formatCount(value);
  const unit = count === "1" ? singular : singular + "s";
  return count === null ? "" : url ? linkedText(`${count} ${unit}`, url) : `**${count}** ${unit}`;
}

function communityresult(data) {
  return data?.community_results_by_rest_id?.result ?? data?.community_result?.result;
}

function communityabout(community) {
  const created = date(community.created_at_ms ?? community.created_at_msec ?? community.created_at);
  const creator = normalizeUser(community.creator_results?.result)?.screen_name;
  const policy = value(community.join_policy).toLowerCase();
  const jointext = {
    open: "Anyone can join this Community.",
    closed: "Requests to join must be approved by a moderator.",
    restricted: "Requests to join must be approved by a moderator.",
    inviteonly: "An invitation is required to join this Community.",
  }[policy.replace(/[^a-z]/g, "")];
  const rules = (community.rules ?? []).map((rule, index) => {
    const title = value(rule.name ?? rule.title);
    const description = decodeEntities(value(rule.description));
    if (!title) return "";
    return `${rulebadges[index] ?? (index + 1) + "."} **${markdownLabel(title)}**${description ? "\n-# " + description : ""}`;
  }).filter(Boolean);
  return [
    "### Community Info",
    value(community.description ?? community.core?.description),
    `${EMOJI.users} Only members can tweet.`,
    `${EMOJI.globe} **All Communities are publicly visible.**`,
    jointext && "-# " + jointext,
    (created || creator) && `-# ${EMOJI.joinDate} Created${created ? " " + created : ""}${creator ? ` by [**@${creator}**](https://x.com/${creator})` : ""}`,
    rules.length && "### Rules",
    rules.length && "These are set and enforced by Community admins and are in addition to [twitter’s rules](https://help.x.com/rules-and-policies/twitter-rules).",
    ...rules,
  ].filter(Boolean).join("\n");
}

async function communitypreview({id, tab, gifOrigin, originalUrl}, readQuery) {
  const join = `https://x.com/i/communities/${id}/join`;
  const query = {
    members: "communityMembersQuery",
    moderators: "communityModeratorsQuery",
    about: "CommunityRulesQuery",
    media: "communityTimelineMediaQuery",
  }[tab] ?? "communityTimelineQuery";
  const params = {communityId: id};
  const [data, body, moderatorData] = await Promise.all([
    readQuery("CommunityByRestId", params),
    readQuery(query, tab === "about" ? params : {...params, count: 20}),
    tab === "members" ? readQuery("communityModeratorsQuery", {...params, count: 30}) : null,
  ]);
  const primary = communityresult(data);
  const extras = communityresult(body);
  const community = primary || extras ? {...extras, ...primary, rules: extras?.rules ?? primary?.rules} : null;

  if (tab === "members" || tab === "moderators") {
    if (!body) return null;
    const title = tab === "members" ? "Members" : "Moderators";
    const admin = normalizeUser(community?.admin_results?.result ?? community?.creator_results?.result)?.screen_name;
    const moderators = new Set(userentries(moderatorData ?? (tab === "moderators" ? body : null), 30)
      .map(({user}) => user.screen_name.toLowerCase()));
    return listusers(title, userentries(body), {join, admin, moderators, originalUrl});
  }

  const title = value(community?.name ?? community?.core?.name);
  if (!title) return null;
  const description = formatTextWithEntities(value(community.description ?? community.core?.description), {}, {}, true);
  const image = banner(community);
  const members = countlabel(community.member_count, "Member", `https://x.com/i/communities/${id}/members`);
  const heading = pageheading(2, title, [description, members && "-# " + members].filter(Boolean).join("\n"), linkButton("Join", join));
  if (tab === "media") {
    const tweets = await mediaTimelineTweets([[query, body]], readQuery, {...params, count: 20});
    const gallery = timelineMediaGallery(tweets, undefined, gifOrigin);
    const unavailable = !body && textDisplay(smallText("Couldn't load media from twitter."));
    return {...preview(title, description, image, [heading, gallery ?? unavailable]),
      footer: gallery ? [showMore(originalUrl)] : []};
  }

  const required = [image && mediaGallery([image]), heading];
  if (tab === "about") {
    return preview(title, description, image, [...required, separator(), textDisplay(communityabout(community))]);
  }
  const pinned = new Set([
    ...(community.pinned_tweet_ids ?? []),
    community.pinned_tweet_id,
    community.pinned_tweet_results?.result?.rest_id,
  ].filter(Boolean).map(String));
  const posts = timelineTweets(body).slice(0, 5).map((tweet) => ({...tweet, community_name: tweet.community_name || title}));
  const compact = tweetpreviews(posts, {
    heading: (tweet) => tweet.pinned || pinned.has(String(tweet.id_str))
      ? `${EMOJI.pinned} Pinned by Community mods` : undefined,
  });
  return {...preview(title, description, image, required, compact(MAX_PAYLOAD_BYTES)), compact,
    footer: posts.length ? [showMore(originalUrl)] : []};
}

/*//////////////////////////////////////////////////////////////////////*/

async function twitterlist({id, slug, username, tab, originalUrl}, readQuery) {
  const data = id
    ? await readQuery("ListByIdQuery", {listId: id})
    : await readQuery("listSlugRedirectQuery", {screenName: username, slug});
  const list = data?.list_by_rest_id_v2 ?? data?.list?.result ?? userresult(data)?.owned_list;
  if (!list || /^private$/i.test(list.mode ?? list.accessibility ?? "") || list.private === true) return null;
  const title = value(list.name);
  if (!title) return null;
  const listId = id ?? list.rest_id;
  const url = listId ? `https://x.com/i/lists/${listId}` : `https://x.com/${username}/lists/${slug}`;
  if (tab === "members" || tab === "subscribers" || tab === "followers") {
    const members = tab === "members";
    const body = await readQuery(members ? "listMembersQuery" : "listSubscribersQuery", {listId, count: 10});
    return body ? listusers(members ? "Members" : "Followers", userentries(body), {originalUrl}) : null;
  }
  const posts = timelineTweets(await readQuery("ListTimeline", {listId, count: 5})).slice(0, 5);
  await fillCommunityNames(posts, readQuery);
  const description = formatTextWithEntities(value(list.description), {}, {}, true);
  const image = banner(list);
  const owner = normalizeUser(list.owner_results?.result ?? list.user_results?.result);
  const ownername = owner?.screen_name && `-# **${markdownLabel(owner.name ?? owner.screen_name)}** [@${owner.screen_name}](https://x.com/${owner.screen_name})`;
  const counts = [
    countlabel(list.member_count ?? Number.parseInt(list.members_context, 10), "Member", url + "/members"),
    countlabel(list.subscriber_count ?? Number.parseInt(list.followers_context, 10), "Follower", url + "/subscribers"),
  ].filter(Boolean).join(emspace);
  const required = [
    image && mediaGallery([image]),
    pageheading(3, title, [description, ownername, counts && "-# " + counts].filter(Boolean).join("\n")),
  ];
  const compact = tweetpreviews(posts);
  return {...preview(title, description, image, required, compact(MAX_PAYLOAD_BYTES)), compact,
    footer: posts.length ? [showMore(originalUrl)] : []};
}

async function userlist({tab, id, username, originalUrl}, readQuery) {
  const spec = usertabs[tab];
  if (!spec) return null;
  const [title, query, isprofile] = spec;
  const params = isprofile ? {screenName: username} : {tweetId: id};
  const [data, account] = await Promise.all([
    readQuery(query, {...params, count: 10, includePromotedContent: false}),
    isprofile ? readQuery("UserByScreenName", {screen_name: username, withSafetyModeUserFields: true}) : null,
  ]);
  if (isprofile && normalizeUser(userresult(account))?.protected) return null;
  return data ? listusers(title, userentries(data), {showbio: isprofile, originalUrl}) : null;
}

/*//////////////////////////////////////////////////////////////////////*/

async function articlepreview(target, readQuery, readTweet, readArticle) {
  const data = await readQuery("ArticleByEntityIdQuery", {articleEntityId: target.id});
  const entity = data?.article_result_by_rest_id?.result;
  const backer = entity?.metadata?.tweet_results;
  const tweetId = backer?.rest_id ?? backer?.result?.rest_id;
  const id = /^\d{1,30}$/.test(tweetId ?? "") ? tweetId : target.id;
  let tweet = await readTweet(id);
  if (tweet?.user?.protected || tweet?.notice?.kind === "private") return null;
  if (!tweet?.article?.image || !tweet.article.content) {
    const publicTweet = await readArticle?.(target.originalUrl, id);
    if (publicTweet && (!tweet || tweet.__typename === "TweetTombstone")) tweet = publicTweet;
    else if (publicTweet) {
      fillPostCounts(tweet, publicTweet);
      tweet.article = mergeArticle(tweet.article, publicTweet.article);
    }
  }
  const article = mergeArticle(normalizeArticle(entity), tweet?.article);
  if (!article) return null;
  const spoiler = hasMediaWarning(tweet);
  const url = article.url ?? (/^\d{1,30}$/.test(article.id ?? "") ? "https://x.com/i/article/" + article.id : target.originalUrl);
  return {
    ...preview(article.title, article.preview || article.text, spoiler ? null : article.image,
      articleComponents(article, url, spoiler, 2400, tweet)),
    originalUrl: url,
  };
}

function spacePerson(user) {
  const handle = user.screen_name;
  const label = {parody: "Parody account", commentary: "Commentary account", fan: "Fan account"}[user.account_label];
  return [
    `**${literalMarkdown(decodeEntities(user.name || "@" + handle))}**`,
    handle && smallText(linkedText("@" + handle, "https://x.com/" + handle)),
    label && smallText(EMOJI.parody + " " + label),
  ].filter(Boolean).join("\n");
}

async function spacepreview(target, readSpace, readProfile) {
  const space = await readSpace(target.id);
  if (!space?.title || space.disallow_join || space.is_employee_only) return null;
  const title = value(space.title);
  const host = normalizeUser(space.creator_results?.result);
  if (host?.screen_name && !host.account_label && readProfile) {
    host.account_label = (await readProfile(host.screen_name))?.account_label;
  }
  const speakers = (space.participants?.speakers ?? [])
    .map((person) => normalizeUser(person.user_results?.result ?? person))
    .filter((person) => person?.screen_name && person.screen_name !== host?.screen_name);
  const {duration} = spaceSummary(space);
  const state = {Ended: "ENDED", TimedOut: "ENDED", Running: "LIVE", NotStarted: "SCHEDULED"}[space.state];
  const description = [state, duration].filter(Boolean).join(" · ");
  return {
    ...preview(title, description, null, [textDisplay([
      smallText(description), "## " + literalMarkdown(decodeEntities(title)),
      host && "### Host", host && spacePerson(host),
      speakers.length && "### Speakers", ...speakers.slice(0, 5).map(spacePerson),
    ].filter(Boolean).join("\n"))]),
    footer: speakers.length > 5 && target.originalUrl
      ? [showMore(target.originalUrl)] : [],
  };
}

export async function specializedPreview(target, {readQuery, readTweet, readArticle, readSpace, pageMetadata, readHistory, readProfile, readContact}) {
  switch (target.type) {
    case "article":
      return articlepreview(target, readQuery, readTweet, readArticle);
    case "space":
      return spacepreview(target, readSpace, readProfile);
    case "conferences":
    case "branded-likes":
      return flaggedpage(target.type);
    case "about-user":
      return aboutpreview(target, readQuery, readHistory, readProfile, readContact);
    case "removed-bio": {
      const description = "Extended bios were unfortunately removed server-side :(";
      return preview("Removed", description, null, [textDisplay("**Removed**\n-# " + description)]);
    }
    case "community":
      return communitypreview(target, readQuery);
    case "list":
      return twitterlist(target, readQuery);
    case "user-list":
      return userlist(target, readQuery);
    case "chat-invite":
      return chatpreview(target, pageMetadata);
    default:
      return metadataPreview(await pageMetadata(), target, target.originalUrl);
  }
}

