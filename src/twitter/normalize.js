import notices from "../../assets/notices.json" with {type: "json"};
import {normalizework} from "./work.js";

function get(object, path) {
  return path.split(".").reduce((value, key) => value?.[key], object);
}

function textValue(value) {
  return typeof value === "string" && value.trim() ? value.trim() : "";
}

/*//////////////////////////////////////////////////////////////////////*/

function cardBindings(card) {
  const values = card?.legacy?.binding_values ?? card?.binding_values ?? {};
  return Array.isArray(values) ? Object.fromEntries(values.map(({key, value}) => [key, value])) : values;
}

function parsePoll(card) {
  const name = card?.legacy?.name || card?.name || "";
  const match = name.match(/^poll(\d)choice/);
  if (!match) return null;
  const values = cardBindings(card);
  const choices = [];
  for (let index = 1; index <= Number(match[1]); index += 1) {
    const label = values[`choice${index}_label`]?.string_value;
    if (!label) continue;
    choices.push({ label, count: Number(values[`choice${index}_count`]?.string_value ?? 0) });
  }
  return choices.length
    ? {
        choices,
        ends_at: values.end_datetime_utc?.string_value || null,
        counts_are_final: values.counts_are_final?.boolean_value === true,
      }
    : null;
}

function parseCard(card, entities) {
  if (!card) return null;
  const values = cardBindings(card);
  const image =
    values.thumbnail_image_original?.image_value ??
    values.photo_image_full_size_original?.image_value ??
    values.player_image_original?.image_value ??
    values.summary_photo_image_original?.image_value ??
    values.thumbnail_image?.image_value ??
    null;
  const shortcut = values.card_url?.string_value ?? card.legacy?.url ?? card.url;
  const link = entities?.find((entity) => entity.url === shortcut);
  const destination = values.website_dest_url?.string_value ?? values.website_url?.string_value ??
    link?.unwound_url ?? link?.expanded_url ?? shortcut ?? null;
  const title = values.title?.string_value ?? null;
  if (!title && !image && !destination) return null;
  return {
    title,
    description: values.description?.string_value ?? null,
    domain: values.vanity_url?.string_value ?? values.domain?.string_value ?? null,
    image: image?.url ?? null,
    width: image?.width,
    height: image?.height,
    shortcut,
    name: card.legacy?.name ?? card.name,
    destination,
  };
}

/*//////////////////////////////////////////////////////////////////////*/

function labelFromVerification(user) {
  const reason = textValue(
    user?.verification_info?.reason?.description?.text || user?.verification_info?.reason?.text,
  );
  const type = textValue(user?.verification?.verified_type).toLowerCase();
  if (type === "government") return "GovernmentLabel";
  if (type === "business" || type === "organization") return "BusinessLabel";
  if (/government account|government or multilateral|multilateral organization account/i.test(reason)) {
    return "GovernmentLabel";
  }
  if (/business account|official organization/i.test(reason)) return "BusinessLabel";
  return "";
}

function accountLabel(value) {
  if (value === true) return "parody";
  const label = textValue(value).toLowerCase();
  return ["parody", "commentary", "fan"].includes(label) ? label : undefined;
}

export function affiliationHandles(...values) {
  const handles = new Map();
  for (const value of values.flat(Infinity)) {
    const source = value?.screen_name ?? value?.username ?? value?.user?.screen_name ??
      value?.user_results?.result?.core?.screen_name ?? value?.url?.url ?? value?.url ?? value;
    if (typeof source !== "string") continue;
    const handle = source.match(/^@?([A-Za-z0-9_]{1,15})$/)?.[1] ??
      source.match(/^https:\/\/(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})(?=\/?(?:[?#]|$))/i)?.[1];
    if (handle && !handles.has(handle.toLowerCase())) handles.set(handle.toLowerCase(), handle);
  }
  return [...handles.values()];
}

function affiliationLabels(user) {
  const fields = [user.affiliates_highlighted_label, user.identity_profile_labels_highlighted_label];
  return fields.flatMap((field) => [field?.label, field?.label?.auxiliary_user_labels, field?.labels].flat().filter(Boolean));
}

function userAffiliations(user) {
  const reason = user.verification_info?.reason?.description;
  const links = /\baffiliate\b/i.test(reason?.text ?? "")
    ? reason.entities?.map((entity) => entity.ref?.url) : [];
  const badges = affiliationLabels(user).filter((label) => !/^automated$/i.test(label.description ?? ""));
  return affiliationHandles(user.affiliations, user.affiliation, user.affiliated_with, badges,
    user.about_profile?.affiliate_username, links);
}

function professionalId(professional) {
  const id = professional?.rest_id ?? professional?.id_str ?? professional?.id;
  if (/^\d{1,30}$/.test(id ?? "")) return String(id);
  if (typeof id !== "string") return null;
  try {
    return atob(id).match(/^Professional:(\d{1,30})$/)?.[1] ?? null;
  } catch {
    return null;
  }
}

function* profilePageResults(html, username) {
  if (!username) return;
  const identities = new Set();
  for (const [, payload] of html.matchAll(/\bvalue:("(?:\\.|[^"\\])*")/g)) {
    if (!payload.startsWith('"{\\"data\\":{\\"user_result_by_screen_name\\":')) continue;
    try {
      const data = JSON.parse(JSON.parse(payload));
      const result = data?.data?.user_result_by_screen_name?.result;
      if (!result) continue;
      if ((result.core?.screen_name ?? result.legacy?.screen_name)?.toLowerCase() === username.toLowerCase()) {
        if (typeof result.id === "string") identities.add(result.id);
        yield result;
      } else if (identities.has(result.id)) {
        yield result;
      }
    } catch {
      continue;
    }
  }
}

export function profilePageIdentity(html, username) {
  let identity = null;
  let privacy = null;
  let work;
  for (const result of profilePageResults(html, username)) {
    if (result.identity_profile_labels_highlighted_label || result.professional || result.parody_commentary_fan_label) identity ??= normalizeUser(result);
    const protectedAccount = result.privacy?.protected ?? result.legacy?.protected ?? result.protected;
    if (typeof protectedAccount === "boolean") privacy ??= normalizeUser(result);
    work ??= normalizework(result.work_experience);
    if (identity && privacy && work) break;
  }
  const user = identity ?? privacy;
  return user || work ? {...user, ...(privacy ? {protected: privacy.protected} : {}), work_experience: work} : null;
}

export function profilePageTweets(html, username) {
  for (const result of profilePageResults(html, username)) {
    const tweets = timelineTweets(result);
    if (tweets.length) return tweets.slice(0, 5);
  }
  return [];
}

export function normalizeUser(user) {
  if (!user || typeof user !== "object") return null;
  if (user.result && !user.core && !user.legacy) return normalizeUser(user.result);
  const legacy = user.legacy ?? {};
  const core = user.core ?? {};
  const highlighted = user.highlighted_label ?? legacy.highlighted_label ??
    affiliationLabels(user).find((label) => /^automated$/i.test(label.description ?? ""));
  const labelType = labelFromVerification(user) || highlighted?.user_label_type || highlighted?.userLabelType;
  const professional = user.professional ?? legacy.professional;
  const professionalid = professionalId(professional);
  const categories = (professional?.category ?? professional?.categories ?? [])
    .map((category) => category?.name ?? category)
    .filter((category) => typeof category === "string" && category);
  const label = accountLabel(user.parody_commentary_fan_label ?? legacy.parody_commentary_fan_label ??
    user.account_label ?? user.parody);
  const translator = user.profile_translation?.translator_type ?? legacy.translator_type ?? user.translator_type;
  const affiliations = userAffiliations(user);

  return {
    id_str: user.rest_id ?? legacy.id_str ?? user.id_str,
    screen_name: core.screen_name ?? legacy.screen_name ?? user.screen_name,
    name: core.name ?? legacy.name ?? user.name,
    description: user.profile_bio?.description ?? legacy.description ?? user.description,
    work_experience: normalizework(user.work_experience ?? legacy.work_experience),
    resolved_links: user.resolved_links ?? user.profile_bio?.resolved_links ?? legacy.resolved_links,
    location:
      (typeof user.location === "string" ? user.location : user.location?.location) ??
      legacy.location,
    url: user.website?.url ?? legacy.url ?? user.url,
    profile_image_url_https:
      user.avatar?.image_url ?? legacy.profile_image_url_https ?? user.profile_image_url_https,
    profile_banner_url: user.banner?.image_url ?? legacy.profile_banner_url ?? user.profile_banner_url,
    created_at: core.created_at ?? legacy.created_at ?? user.created_at,
    protected: user.privacy?.protected ?? legacy.protected ?? user.protected,
    verified: user.verification?.verified === true || legacy.verified === true,
    is_blue_verified: user.is_blue_verified === true || legacy.ext_is_blue_verified === true,
    followers_count: user.relationship_counts?.followers ?? legacy.followers_count,
    friends_count: user.relationship_counts?.following ?? legacy.friends_count,
    statuses_count: user.tweet_counts?.tweets ?? user.statuses_count ?? legacy.statuses_count,
    favourites_count: user.favourites_count ?? user.favorites_count ?? legacy.favourites_count ?? legacy.favorites_count,
    entities: {...user.entities, ...legacy.entities, ...user.profile_bio?.entities},
    ...(categories.length || professionalid ? {professional: {categories, id_str: professionalid}} : {}),
    account_label: label,
    parody: label === "parody",
    locked_notice: user.account_lock?.message ?? user.account_warning?.text ?? null,
    is_translator: legacy.is_translator === true || user.is_translator === true ||
      user.misc?.is_translator === true || /^moderator$/i.test(translator ?? ""),
    translator_type: translator,
    ...(highlighted?.description || labelType
      ? {
          highlighted_label: {
            ...(highlighted?.description ? { description: highlighted.description } : {}),
            ...(highlighted?.url ? { url: highlighted.url?.url ?? highlighted.url } : {}),
            ...(labelType ? { user_label_type: labelType } : {}),
            ...(highlighted?.screen_name ? {screen_name: highlighted.screen_name} : {}),
          },
        }
      : {}),
    ...(affiliations.length ? {affiliations} : {}),
    pinned_tweet_ids: user.pinned_items?.tweet_ids_str ?? legacy.pinned_tweet_ids_str ?? [],
  };
}

/*//////////////////////////////////////////////////////////////////////*/

function mediaFromLegacy(legacy) {
  return legacy?.extended_entities?.media ?? legacy?.entities?.media ?? [];
}

function videoFromMedia(media) {
  const video = media.find((item) => item.type === "video" || item.type === "animated_gif");
  if (!video) return null;
  return {
    poster: video.media_url_https,
    variants: (video.video_info?.variants ?? []).map((variant) => ({
      content_type: variant.content_type,
      bitrate: variant.bitrate,
      url: variant.url,
    })),
  };
}

function translated(data, provider) {
  const text = typeof data === "string" ? data : data?.text ?? data?.translation;
  if (typeof text !== "string" || !text.trim() || data.translation_available === false) return null;
  const code = data.destination_language ?? data.target_language ?? data.destinationLanguage ?? data.dst_lang;
  let language = code;
  if (typeof code === "string" && /^[a-z]{2,3}(?:-[a-z\d]{2,8})*$/i.test(code)) {
    try {
      language = new Intl.DisplayNames("en", {type: "language"}).of(code);
    } catch {
      language = code;
    }
  }
  return {text, code, language, entities: data.entities, provider};
}

/*//////////////////////////////////////////////////////////////////////*/

function unavailableTweet(id, notice) {
  return {__typename: "TweetTombstone", id_str: id, id, notice, tombstone: {text: {text: notice.text}}};
}

function unavailableNotice(tweet) {
  const reason = tweet.reason ?? "";
  const text = textValue(tweet.tombstone?.text?.text ?? tweet.tombstone?.text);
  if (/^protected(?:user|tweet)?$/i.test(reason) ||
    /account owner limits who can view|protected account/i.test(text)) return notices.private;
  if (/^(?:nsfwviewerhasnostatedage|nsfwviewerunderage|agerestricted)$/i.test(reason) ||
    /\bage[- ]restricted\b|\bunder 18\b/i.test(text)) return notices["age-restricted"];
  if (/^nsfwloggedout$/i.test(reason) ||
    /(?:log|sign) in to (?:twitter|x) to view|to view this media.{0,35}(?:log|sign) in/i.test(text)) {
    return notices["age-restricted"];
  }
  if (/\bwithheld (?:in|from)|\bcountry[- ]withheld\b/i.test(text)) return notices["country-withheld"];
  if (/\bcopyright (?:holder|claim|complaint|report|violation)|\bdmca (?:notice|takedown)/i.test(text)) return notices.copyright;
  if (/^suspended(?:user|account)?$/i.test(reason) ||
    /\bsuspended account\b|\baccount (?:is|was|has been) suspended\b/i.test(text)) return notices.suspended;
  if (/\bdeactivated account\b|\baccount (?:is|was|has been) deactivated\b/i.test(text)) return notices.deactivated;
  if (/\b(?:blocked you|you(?:’ve|'ve| have) been blocked)\b/i.test(text)) return notices.blocked;
  if (/\b(?:only subscribers|for subscribers only|subscriber[- ]only|exclusive to subscribers)\b/i.test(text)) {
    return notices["subscriber-only"];
  }
  if (/violated the (?:x|twitter) rules/i.test(text) && /public.s interest/i.test(text)) return notices["public-interest"];
  if (/^bouncedeleted$/i.test(reason) || /violated the (?:x|twitter) rules/i.test(text)) return notices.rules;
  if (/^(?:deleted|deletedbyauthor|authordeleted)$/i.test(reason) ||
    /deleted by (?:the )?(?:(?:post|tweet) )?author/i.test(text)) return notices.deleted;
  return notices.unavailable;
}

function interventionNotice(pivot) {
  const text = textValue(pivot?.text?.text ?? pivot?.text).trim();
  if (!text) return null;
  if (pivot.softInterventionDisplayType === "Fosnr") {
    return {kind: "visibility-limited", text, url: notices.rules.url};
  }
  if (/\bmade with ai\b/i.test(text)) return null;
  if (/\b(?:manipulated|synthetic) media\b/i.test(text)) return notices["manipulated-media"];
  if (/\b(?:disputed|misleading) information\b/i.test(text)) return notices["misleading-information"];
  return null;
}

function restrictedActions(tweet) {
  const names = {
    Reply: "reply",
    Retweet: "retweet",
    Like: "like",
    AddToBookmarks: "bookmark",
  };
  const actions = (tweet.limitedActionResults?.limited_actions ?? []).map(({action}) => names[action])
    .filter(Boolean);
  const policy = tweet.tweet?.legacy?.conversation_control?.policy ?? tweet.tweet?.conversation_control?.policy ??
    tweet.legacy?.conversation_control?.policy ?? tweet.conversation_control?.policy;
  if (policy && !/^(?:everyone|all|none)$/i.test(policy)) actions.push("reply");
  return [...new Set(actions)];
}

export function normalizeArticle(article) {
  const title = textValue(article?.title ?? article?.content_state?.title);
  if (!title) return null;
  const content = [article.content_state, article.content].find((state) =>
    Array.isArray(state?.blocks) && state.blocks.some((block) => textValue(block?.text)));
  const text = content?.blocks.map((block) => textValue(block?.text)).join("\n\n").trim() || textValue(article.plain_text);
  return {
    id: article.rest_id ?? article.id,
    title,
    preview: textValue(article.preview_text),
    text,
    content,
    image: (article.cover_media ?? article.cover_media_results?.result)?.media_info?.original_img_url,
  };
}

export function mergeArticle(article, fallback) {
  if (!article || !fallback) return article ?? fallback;
  if (article.id && fallback.id && String(article.id) !== String(fallback.id)) return article;
  return {
    id: article.id ?? fallback.id,
    title: article.title || fallback.title,
    preview: article.preview || fallback.preview,
    text: (article.content ? article.text : fallback.content ? fallback.text : article.text) || fallback.text,
    content: article.content ?? fallback.content,
    image: article.image || fallback.image,
    url: article.url || fallback.url,
  };
}

function replyRecipients(handle, userId, mentions, limit) {
  const handles = new Map();
  for (const mention of mentions ?? []) {
    if (!mention.screen_name || !(mention.indices?.[1] <= limit)) continue;
    const {screen_name, id_str} = mention;
    handles.set(screen_name.toLowerCase(), {screen_name, id_str});
  }
  if (handle && !handles.has(handle.toLowerCase())) {
    return [{screen_name: handle, id_str: userId}, ...handles.values()];
  }
  return [...handles.values()];
}

export function normalizeSyndicationTweet(tweet, id) {
  if (!tweet) return tweet;
  if (tweet.__typename === "TweetTombstone" || tweet.__typename === "TweetUnavailable" || tweet.user?.protected) {
    return normalizeTweet(tweet, id);
  }
  if (tweet.article) tweet.article = normalizeArticle(tweet.article);
  const quoted = tweet.quoted_tweet ?? tweet.quoted_status;
  if (quoted && !tweet.quoting) tweet.quoting = normalizeSyndicationTweet(quoted, tweet.quoted_status_id_str);
  if (tweet.content_disclosure) tweet.labels = {...tweet.labels, ...tweetDisclosures(tweet)};
  if (tweet.card) {
    tweet.poll ??= parsePoll(tweet.card);
    if (!tweet.poll) tweet.card_details ??= parseCard(tweet.card, tweet.entities?.urls);
  }
  if (tweet.reply_count == null && Number.isSafeInteger(tweet.conversation_count)) {
    tweet.reply_count = tweet.conversation_count;
  }
  const parentId = tweet.in_reply_to_status_id_str ?? tweet.parent?.id_str;
  if (!/^\d{1,30}$/.test(parentId ?? "")) return tweet;
  const handle = tweet.in_reply_to_screen_name ??
    (tweet.parent?.id_str === parentId ? tweet.parent.user?.screen_name : undefined);
  const start = tweet.display_text_range?.[0] ?? 0;
  return {
    ...tweet,
    in_reply_to_status_id_str: parentId,
    in_reply_to_screen_name: handle,
    reply_to: replyRecipients(handle, tweet.in_reply_to_user_id_str, tweet.entities?.user_mentions, start),
    reply_text_start: start,
    text_display_end: tweet.display_text_range?.[1],
  };
}

export function tweetDisclosures(tweet) {
  const value = tweet?.content_disclosure ?? tweet?.legacy?.content_disclosure;
  return {
    ai_generated: value?.ai_generated_disclosure?.has_ai_generated_media === true,
    paid_partnership: value?.advertising_disclosure?.is_paid_promotion === true,
  };
}

export function normalizeTweet(tweet, fallbackId) {
  if (!tweet || typeof tweet !== "object") return null;
  if (tweet.__typename === "TweetWithVisibilityResults" && tweet.tweet) {
    const normalized = normalizeTweet({
      ...tweet.tweet,
      birdwatch_pivot: tweet.birdwatch_pivot ?? tweet.tweet.birdwatch_pivot,
    }, fallbackId);
    if (normalized?.__typename !== "Tweet") return normalized;
    const interstitial = tweet.tweetInterstitial;
    if (interstitial?.displayType === "NonCompliant" ||
        /public.s interest/i.test(interstitial?.text?.text ?? "")) {
      normalized.notice = notices["public-interest"];
    }
    const label = interventionNotice(tweet.softInterventionPivot) ?? interventionNotice(interstitial);
    if (label) normalized.notice ??= label;
    if (/\bmade with ai\b/i.test(textValue(tweet.softInterventionPivot?.text?.text ?? interstitial?.text?.text))) {
      normalized.labels = {...normalized.labels, ai_generated: true};
    }
    if (tweet.mediaVisibilityResults || tweet.sensitive_media_warning) normalized.possibly_sensitive = true;
    normalized.restricted_actions = [...new Set([...normalized.restricted_actions, ...restrictedActions(tweet)])];
    return normalized;
  }
  if (tweet.__typename === "TweetTombstone" || tweet.__typename === "TweetUnavailable") {
    return unavailableTweet(tweet.rest_id ?? fallbackId, unavailableNotice(tweet));
  }

  const legacy = tweet.legacy ?? tweet;
  const community = tweet.community_results?.result ?? tweet.community;
  const communityId = community?.id_str ?? community?.rest_id;
  const note = tweet.note_tweet?.note_tweet_results?.result;
  const details = tweet.details ?? {};
  const counts = tweet.counts ?? {};
  const id = tweet.rest_id ?? legacy.id_str ?? fallbackId;
  const user = normalizeUser(get(tweet, "core.user_results.result") ?? tweet.user_results?.result ?? tweet.user);
  if (user?.protected) return unavailableTweet(id, notices.private);

  const text = note?.text || legacy.full_text || details.full_text || legacy.text || "";
  const parentId = legacy.in_reply_to_status_id_str ?? details.in_reply_to_status_id_str;
  const parentHandle = legacy.in_reply_to_screen_name ?? get(tweet, "reply_to_user_results.result.core.screen_name");
  const legacyTextStart = parentId ? legacy.display_text_range?.[0] ?? 0 : 0;
  const noteTextStart = parentId && note?.text ? note.display_text_range?.[0] : undefined;
  const replyTextStart = note?.text ? noteTextStart ?? 0 : legacyTextStart;
  const noteMentions = noteTextStart ? note.entity_set?.user_mentions : undefined;
  const mentions = noteMentions ?? legacy.entities?.user_mentions ?? tweet.mention_entities;
  const mentionLimit = noteMentions ? noteTextStart : legacyTextStart;
  const replyTo = parentId ? replyRecipients(parentHandle, legacy.in_reply_to_user_id_str, mentions, mentionLimit) : [];
  const legacyMedia = mediaFromLegacy(legacy);
  const relayMedia = Array.isArray(tweet.media_entities2) ? tweet.media_entities2 : [];
  const chars = relayMedia.length ? Array.from(text) : [];
  const media = relayMedia.length ? relayMedia.map((item) => {
    const fallback = legacyMedia.find((entry) => entry.id_str === item.id_str);
    const indices = item.indices ?? [];
    const indexed = indices.length === 2 ? chars.slice(...indices).join("") : "";
    const url = item.url ?? fallback?.url ?? indexed.match(/^https?:\/\/t\.co\/[a-z\d]+$/i)?.[0];
    return {...fallback, ...item, url};
  }) : legacyMedia;
  const quoted = get(tweet, "quoted_status_result.result") ?? get(tweet, "quoted_tweet_results.result") ??
    legacy.quoted_status_result?.result;
  const retweeted = legacy.retweeted_status_results?.result ?? legacy.retweeted_status_result?.result ??
    tweet.retweeted_status_results?.result ?? tweet.retweeted_status_result?.result ?? tweet.retweeted_tweet_results?.result;
  const article = tweet.article?.article_results?.result ?? tweet.article;
  const card = parseCard(tweet.card, legacy.entities?.urls ?? tweet.url_entities);
  const notePivot = tweet.birdwatch_pivot;
  const groktranslation = tweet.grok_translated_post_with_availability;
  const groknote = notePivot?.note?.grok_translated_community_note_with_availability;
  const translation = translated(groktranslation?.data ?? groktranslation?.grok_translated_post ??
    groktranslation?.translation, "grok") ?? translated(tweet.translation);
  const noteTranslation = translated(groknote?.data, "grok") ??
    translated(notePivot?.translated_subtitle ?? notePivot?.translation);
  const mediaTags = [
    ...media.flatMap((item) => item.features?.all?.tags ?? item.media_tag?.tags ?? []),
    ...Object.values(legacy.extended_entities?.media_tags ?? {}).flat(),
    ...(tweet.media_tags ?? []),
  ].map((tag) => normalizeUser(tag.user_results?.result ?? tag.user ?? tag))
    .filter((user, index, users) => user?.screen_name &&
      users.findIndex((other) => other?.screen_name === user.screen_name) === index);
  const stock = tweet.cashtag_info?.stock ?? tweet.stock;

  return {
    __typename: "Tweet",
    id_str: id,
    id,
    text,
    full_text: text,
    lang: legacy.lang ?? tweet.lang,
    community_id: /^\d{1,30}$/.test(communityId ?? "") ? String(communityId) : undefined,
    community_name: textValue(community?.name ?? community?.core?.name) || undefined,
    richtext_tags: note?.richtext?.richtext_tags,
    resolved_links: note?.resolved_links ?? legacy.resolved_links ?? tweet.resolved_links,
    created_at: legacy.created_at ?? details.created_at_ms,
    reply_count: legacy.reply_count ?? counts.reply_count,
    retweet_count: legacy.retweet_count ?? counts.retweet_count,
    favorite_count: legacy.favorite_count ?? counts.favorite_count,
    quote_count: legacy.quote_count ?? counts.quote_count,
    bookmark_count: legacy.bookmark_count ?? counts.bookmark_count,
    view_count: tweet.views?.count ?? legacy.view_count,
    views: tweet.views?.count != null ? { count: tweet.views.count } : undefined,
    possibly_sensitive: legacy.possibly_sensitive === true || tweet.possibly_sensitive === true ||
      Boolean(legacy.sensitive_media_warning || tweet.sensitive_media_warning),
    user,
    entities: {
      ...legacy.entities,
      ...(tweet.url_entities?.length ? {urls: tweet.url_entities} : {}),
      ...note?.entity_set,
    },
    extended_entities: { media },
    mediaDetails: media,
    photos: media
      .filter((item) => item.type === "photo" && item.media_url_https)
      .map((item) => ({ url: item.media_url_https })),
    video: videoFromMedia(media),
    edit_control: tweet.edit_control,
    isEdited: (tweet.edit_control?.edit_tweet_ids?.length ?? 0) > 1,
    in_reply_to_status_id_str: parentId,
    in_reply_to_screen_name: parentHandle,
    reply_to: replyTo,
    reply_text_start: replyTextStart,
    text_display_end: (note?.text ? note.display_text_range : legacy.display_text_range)?.[1],
    text_incomplete: !note?.text && Boolean(tweet.note_tweet || legacy.truncated),
    quoted_status_id_str: legacy.quoted_status_id_str ?? tweet.quoted_status_id_str,
    quoting: quoted ? normalizeTweet(quoted, legacy.quoted_status_id_str) : null,
    retweeting: retweeted ? normalizeTweet(retweeted) : null,
    manual_retweet: !retweeted ? text.match(/^RT\s+@([a-z\d_]{1,15})(?=[:\s]|$)/i)?.[1] ?? null : null,
    restricted_actions: restrictedActions(tweet),
    translation,
    location: legacy.place?.country ?? tweet.place?.country ?? tweet.post_country ?? user?.about?.basedIn,
    media_tags: mediaTags,
    stock,
    poll: parsePoll(tweet.card),
    ...(card?.image
      ? { card: { binding_values: { thumbnail_image: { image_value: { url: card.image } } } } }
      : {}),
    card_details: card,
    community_note: notePivot
      ? {
          title: notePivot.title || notePivot.shorttitle || null,
          text: notePivot.subtitle?.text || null,
          url: notePivot.destinationUrl || notePivot.destination_url || null,
          entities: notePivot.subtitle?.entities,
          translation: noteTranslation,
        }
      : null,
    article: normalizeArticle(article),
    source: tweet.source ?? legacy.source ?? null,
    labels: tweet.content_disclosure || legacy.content_disclosure ? tweetDisclosures(tweet) : undefined,
  };
}

/*//////////////////////////////////////////////////////////////////////*/

function timelineItems(data) {
  const items = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node.instructions)) {
      for (const instruction of node.instructions) {
        const add = (item, entryId) => {
          if (!item || item.promotedMetadata || item.promoted_metadata) return;
          const pinned = (instruction.type ?? instruction.__typename) === "TimelinePinEntry" ||
            (item.socialContext ?? item.social_context)?.contextType === "Pin";
          items.push({item, pinned, entryId});
        };
        const entries = instruction.entries ?? (instruction.entry ? [instruction.entry] : []);
        for (const entry of entries) {
          const content = entry.content;
          add(content?.itemContent ?? content?.content ?? entry.item?.itemContent, entry.entryId);
          for (const module of content?.items ?? []) {
            add(module.item?.itemContent ?? module.item?.content ?? module.itemContent ?? module.content, module.entryId);
          }
        }
        for (const module of instruction.moduleItems ?? instruction.module_items ?? []) {
          add(module.item?.itemContent ?? module.item?.content ?? module.itemContent ?? module.content, module.entryId);
        }
      }
      return;
    }
    for (const value of Object.values(node)) visit(value);
  };
  visit(data);
  return items;
}

export function timelineTweets(data, {includeTombstones = false} = {}) {
  const tweets = new Map();
  for (const {item, pinned, entryId} of timelineItems(data)) {
    const id = entryId?.match(/(?:^|-)tweet-(\d+)$/)?.[1];
    const tweet = normalizeTweet(item.tweet_results?.result ?? item.tweetResult?.result, id);
    if (!tweet?.id_str || (!includeTombstones && tweet.__typename === "TweetTombstone")) continue;
    const previous = tweets.get(tweet.id_str);
    if (previous) previous.pinned ||= pinned;
    else tweets.set(tweet.id_str, {...tweet, pinned});
  }
  return [...tweets.values()];
}

export function tweetConversation(data, id, showReplies) {
  const tweets = timelineTweets(data, {includeTombstones: true});
  const byId = new Map(tweets.map((tweet) => [tweet.id_str, tweet]));
  const focal = byId.get(id);
  const ancestors = [];
  const seen = new Set([id]);
  let parent = focal?.in_reply_to_status_id_str;
  while (parent && byId.has(parent) && !seen.has(parent) && ancestors.length < 9) {
    const tweet = byId.get(parent);
    ancestors.unshift(tweet);
    seen.add(parent);
    parent = tweet.in_reply_to_status_id_str;
  }
  const replies = showReplies
    ? tweets.filter((tweet) => tweet.in_reply_to_status_id_str === id && tweet.id_str !== id)
    : [];
  return {focal, ancestors, replies};
}

/*//////////////////////////////////////////////////////////////////////*/

export function normalizeStock(data) {
  const asset = data?.finance_asset_data?.asset;
  const price = asset?.quote?.price;
  const currency = price?.currency_code ?? asset?.stock?.currency;
  const amount = price?.units == null ? NaN : Number(price.units) + Number(price.nanos ?? 0) / 1e9;
  if (!asset?.ticker || !Number.isFinite(amount) || !/^[A-Z]{3}$/.test(currency)) return null;
  const change = asset.quote.change_24h_percent;
  return {
    name: asset.name,
    symbol: asset.ticker,
    price: new Intl.NumberFormat("en", {style: "currency", currency}).format(amount),
    change: typeof change === "number" && Number.isFinite(change)
      ? (change > 0 ? "+" : "") + change.toFixed(2) + "%" : "",
  };
}

function formatHour(slot) {
  if (slot?.time?.hour == null) return "";
  const hour = Number(slot.time.hour);
  const minute = String(slot.time.minute ?? 0).padStart(2, "0");
  return `${hour % 12 || 12}:${minute} ${hour >= 12 ? "PM" : "AM"}`;
}

export function normalizeSpotlights(data) {
  const modules = (data?.user_result_by_screen_name?.result?.profilemodules?.v1 ?? [])
    .map((item) => item.profile_module)
    .filter(Boolean);
  const about = modules.find((module) => module.__typename === "AboutModule");
  const communitiesModule = modules.find((module) => module.__typename === "CommunitiesModule");
  const hours = about?.data?.open_times ?? {};
  const contact = about?.data?.contact_info ?? {};
  const email = about?.data?.email ?? about?.data?.email_address ?? contact.email ?? contact.email_address;
  const phone = about?.data?.phone_number ?? about?.data?.phone ?? contact.phone_number ?? contact.phone;
  const opens = formatHour(hours.opens);
  const closes = formatHour(hours.closes);
  const locationSpotlight = about
    ? {
        url: about.data?.website?.url ?? "",
        address: about.data?.address?.formatted_address ?? "",
        status: hours.is_open === true ? "Open" : hours.is_open === false ? "Closed" : "",
        hours: [opens && `Opens ${opens}`, closes && `Closes ${closes}`].filter(Boolean).join(" · "),
        imageUrl: about.data?.google_verification_data?.static_map_image_url ?? "",
        email: textValue(email?.address ?? email?.email_address ?? email?.email ?? email?.value ?? email),
        phone: textValue(phone?.formatted_phone_number ?? phone?.display_phone_number ?? phone?.display_value ??
          phone?.phone_number ?? phone?.number ?? phone?.value ?? phone),
      }
    : null;
  const communities = (communitiesModule?.config?.community_results ?? [])
    .map((item) => item?.result ?? item)
    .map((community) => ({
      name: community?.name ?? community?.core?.name ?? "",
      description: community?.description ?? community?.core?.description ?? "",
      members: community?.member_count,
      bannerUrl:
        community?.custom_banner_media?.media_info?.original_img_url ??
        community?.default_banner_media?.media_info?.original_img_url ??
        "",
    }))
    .filter((community) => community.name);
  return { locationSpotlight, communities };
}

export function normalizeAbout(data) {
  const user = data?.user_result_by_screen_name?.result;
  const profile = user?.about_profile ?? {};
  if (!user) return null;
  const since = Number(user.verification_info?.reason?.verified_since_msec);
  return {
    basedIn: profile.account_based_in ?? null,
    source: profile.source?.name ?? profile.source?.text ?? profile.source ?? null,
    usernameChanges: Number(profile.username_changes?.count ?? 0) || 0,
    usernameChangedAt: profile.username_changes?.last_changed_at_msec ??
      profile.username_changes?.last_changed_at ?? profile.username_changes?.last_changed_at_ms ?? null,
    verifiedSince: Number.isFinite(since) ? since : null,
    affiliations: userAffiliations(user),
    identityVerified: user.verification_info?.is_identity_verified === true,
  };
}

