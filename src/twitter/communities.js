import {graphql} from "./graphql.js";
import {loadSessions} from "./sessions.js";

export function communityQuery(env) {
  const sessions = loadSessions(env);
  return (query, vars) => sessions.length ? graphql(sessions, query, vars).catch(() => null) : null;
}

/*//////////////////////////////////////////////////////////////////////*/

export async function fillCommunityNames(tweets, readQuery) {
  const groups = new Map();
  const visited = new Set();
  const visit = (tweet) => {
    if (!tweet || visited.has(tweet)) return;
    visited.add(tweet);
    if (tweet.community_id && !tweet.community_name) {
      if (!groups.has(tweet.community_id)) groups.set(tweet.community_id, []);
      groups.get(tweet.community_id).push(tweet);
    }
    visit(tweet.quoting);
    visit(tweet.retweeting);
  };
  for (const tweet of tweets) visit(tweet);

  await Promise.all([...groups].slice(0, 5).map(async ([id, entries]) => {
    const data = await readQuery("CommunityByRestId", {communityId: id});
    const community = data?.community_results_by_rest_id?.result ?? data?.community_result?.result;
    const name = community?.name ?? community?.core?.name;
    if (typeof name === "string" && name.trim()) {
      for (const tweet of entries) tweet.community_name = name.trim();
    }
  }));
}
