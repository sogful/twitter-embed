import {graphql} from "./graphql.js";
import {normalizeSyndicationTweet, tweetConversation} from "./normalize.js";
import {fillPostCounts} from "./postfallback.js";
import {loadSessions} from "./sessions.js";

async function publicAncestors(tweet, known, readTweet) {
  const byId = new Map(known.map((parent) => [parent.id_str, parent]));
  const seen = new Set([tweet.id_str ?? tweet.id]);
  const ancestors = [];
  let child = tweet;
  while (ancestors.length < 2) {
    const id = child.in_reply_to_status_id_str;
    if (!/^\d{1,30}$/.test(id ?? "") || seen.has(id)) break;
    const inline = child.parent?.id_str === id ? normalizeSyndicationTweet(child.parent, id) : null;
    const parent = byId.get(id) ?? (inline?.in_reply_to_status_id_str ? inline : null) ??
      await readTweet(id).catch(() => null);
    child = parent?.id_str === id ? parent : inline;
    if (!child || child.user?.protected) break;
    if (child !== inline) fillPostCounts(child, inline);
    ancestors.unshift(child);
    seen.add(id);
  }
  return ancestors;
}

/*//////////////////////////////////////////////////////////////////////*/

export async function fetchConversation(target, tweet, env, readTweet) {
  if (!target.replies && !tweet.in_reply_to_status_id_str) return {};
  const sessions = loadSessions(env);
  let conversation = {showReplies: Boolean(target.replies)};
  if (sessions.length && (!tweet.parent || target.replies)) {
    const rankingMode = {recency: "Recency", likes: "Likes", relevance: "Relevance"};
    const data = await graphql(sessions, "TweetDetail", {
      focalTweetId: target.id,
      rankingMode: rankingMode[target.replies] ?? "Relevance",
      withFocalTweet: true,
      withCommunity: true,
      withBirdwatchNotes: true,
      includePromotedContent: false,
      withVoice: true,
      with_rux_injections: false,
    }).catch(() => null);
    if (data) conversation = {...conversation, ...tweetConversation(data, target.id, conversation.showReplies)};
  }
  if ((conversation.ancestors?.length ?? 0) >= 2) return conversation;
  const focal = conversation.focal?.in_reply_to_status_id_str
    ? {...tweet, in_reply_to_status_id_str: conversation.focal.in_reply_to_status_id_str}
    : tweet;
  const ancestors = await publicAncestors(focal, conversation.ancestors ?? [], readTweet);
  return {...conversation, ancestors};
}
