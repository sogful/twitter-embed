import {graphql} from "./graphql.js";
import {timelineTweets} from "./normalize.js";

/*//////////////////////////////////////////////////////////////////////*/

export async function profileTimeline(user, tab, sessions, readTweet, readFallback) {
  if (!tab || user.protected) return [];
  const query = (name, variables) => graphql(sessions, name, variables).catch(() => null);
  const count = 5;

  if (tab === "replies" || tab === "media") {
    const variables = {screenName: user.screen_name, count, userId: user.id_str,
      includePromotedContent: false, withVoice: true, withV2Timeline: true};
    const operations = tab === "replies" ? ["UserRepliesTimeline"] : ["UserPhotoTimeline", "UserVideoTimeline"];
    const timelines = await Promise.all(operations.map((operation) => query(operation, variables)));
    if (!timelines.some(Boolean)) return null;
    const seen = new Set();
    const handle = user.screen_name.toLowerCase();
    return timelines.flatMap((timeline) => timelineTweets(timeline)).filter((tweet) => {
      const id = tweet.id_str;
      if (!/^\d+$/.test(id ?? "") || seen.has(id) || tweet.user?.screen_name?.toLowerCase() !== handle ||
        (tab === "replies" && !tweet.in_reply_to_status_id_str)) return false;
      seen.add(id);
      return true;
    }).sort((left, right) => right.id_str.length - left.id_str.length ||
      right.id_str.localeCompare(left.id_str)).slice(0, count);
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
