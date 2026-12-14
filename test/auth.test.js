import assert from "node:assert/strict";
import test from "node:test";
import { parseEnv } from "node:util";
import { EMOJI, postDescription, userBadges } from "../src/preview/format.js";
import { handleRequest } from "../src/index.js";
import { normalizeTweet, normalizeUser, timelineTweets, tweetConversation } from "../src/twitter/normalize.js";
import { loadSessions } from "../src/twitter/sessions.js";
import { resetSessionRotation, twitterJson } from "../src/twitter/graphql.js";

test("session loader accepts quoted hyphenated and underscored token pairs", () => {
  const sessions = loadSessions({
    "2-XAUTHTOKEN": "\"auth-two\"",
    "2-XCT0": "\"ct0-two\"",
    X_AUTH_3: "auth-three",
    X_CT0_3: "ct0-three",
    X_AUTH_4: "auth-three",
    X_CT0_4: "ct0-three",
  });
  assert.deepEqual(
    sessions.map((session) => session.label),
    ["2", "3"],
  );
});

test("a multiline dotenv session array keeps every complete pair", () => {
  const records = Array.from({length: 25}, (_, index) => ({
    auth_token: "token-" + index,
    ct0: "csrf-" + index,
  }));
  const env = parseEnv("X_SESSIONS='" + JSON.stringify([
    ...records, records[0], {auth_token: "incomplete"},
  ], null, 2) + "'\n");
  const loaded = loadSessions(env).map(({authToken, ct0}) => ({auth_token: authToken, ct0}));
  assert.deepEqual(loaded, records);
});

test("normalized tweets keep note text, views, quotes, and cards", () => {
  const tweet = normalizeTweet({
    rest_id: "55",
    views: { count: "1200" },
    note_tweet: { note_tweet_results: { result: { text: "A much longer post than the preview." } } },
    legacy: {
      full_text: "A much longer",
      created_at: "Wed Dec 10 00:00:00 +0000 2025",
      reply_count: 1,
      retweet_count: 2,
      favorite_count: 3,
      quote_count: 4,
      bookmark_count: 5,
      in_reply_to_screen_name: "bob",
      in_reply_to_status_id_str: "54",
    },
    core: { user_results: { result: { core: { name: "Ada", screen_name: "ada" }, is_blue_verified: true } } },
    quoted_status_result: {
      result: {
        rest_id: "56",
        legacy: { full_text: "Original thought" },
        core: { user_results: { result: { core: { screen_name: "bob" } } } },
      },
    },
    card: {
      legacy: {
        name: "summary",
        binding_values: [
          { key: "title", value: { string_value: "Example" } },
          { key: "domain", value: { string_value: "example.com" } },
          { key: "card_url", value: { string_value: "https://example.com/story" } },
        ],
      },
    },
  });

  assert.equal(tweet.text, "A much longer post than the preview.");
  assert.equal(tweet.views.count, "1200");
  assert.equal(tweet.quoting.user.screen_name, "bob");
  assert.equal(tweet.card_details.title, "Example");
  const description = postDescription(tweet);
  assert.match(description, /A much longer post/);
  assert.match(description, /Replying to \[@bob\]/);
  assert.match(description, /Original thought/);
  assert.match(description, /example\.com/);
  assert.match(description, /Quotes 4/);
  assert.match(description, /Bookmarks 5/);
  assert.match(description, /<:vw:1486030092802195738>/);
});

test("moderation notices preserve denied ancestors and keep protected content out", () => {
  const entry = (id, result) => ({entryId: "tweet-" + id, content: {itemContent: {tweet_results: {result}}}});
  const data = {instructions: [{entries: [
    entry("1", {__typename: "TweetTombstone", tombstone: {text: {text: "This post violated the X Rules. Learn more"}}}),
    entry("2", {rest_id: "2", legacy: {full_text: "parent", in_reply_to_status_id_str: "1"}}),
    entry("3", {rest_id: "3", legacy: {full_text: "reply", in_reply_to_status_id_str: "2"}}),
  ]}]};
  assert.deepEqual(timelineTweets(data).map(({id_str}) => id_str), ["2", "3"]);
  assert.deepEqual(tweetConversation(data, "3", false).ancestors.map(({id_str, notice}) => [id_str, notice?.kind]),
    [["1", "rules"], ["2", undefined]]);

  const protectedPost = normalizeTweet({
    rest_id: "4",
    legacy: {full_text: "private body"},
    user: {legacy: {protected: true, screen_name: "private_author"}},
  });
  assert.equal(protectedPost.notice.kind, "private");
  assert.equal(protectedPost.full_text, undefined);
  assert.equal(protectedPost.user, undefined);
  assert.equal(normalizeTweet({__typename: "TweetUnavailable"}).notice.kind, "unavailable");
  assert.equal(normalizeTweet({__typename: "TweetUnavailable", reason: "BounceDeleted"}).notice.kind, "rules");
});

test("visibility wrappers retain public-interest notices and disabled actions", () => {
  const post = normalizeTweet({
    __typename: "TweetWithVisibilityResults",
    tweet: {rest_id: "4", legacy: {full_text: "visible post"}},
    tweetInterstitial: {displayType: "NonCompliant"},
    limitedActionResults: {limited_actions: [
      {action: "Like"}, {action: "Retweet"}, {action: "AddToBookmarks"}, {action: "CopyLink"}, {action: "Reply"},
    ]},
  });
  assert.equal(post.full_text, "visible post");
  assert.equal(post.notice.kind, "public-interest");
  assert.deepEqual(post.restricted_actions, ["like", "retweet", "bookmark", "reply"]);
});

test("explicit tombstones distinguish account, region, age, and subscription restrictions", () => {
  const phrases = [
    ["This post is from a suspended account.", "suspended"],
    ["This post is from a deactivated account.", "deactivated"],
    ["This post is unavailable because the author blocked you.", "blocked"],
    ["This post has been withheld in Germany in response to a legal demand.", "country-withheld"],
    ["This post was removed after a copyright claim.", "copyright"],
    ["Only subscribers can see this post.", "subscriber-only"],
    ["Age-restricted adult content.", "age-restricted"],
    ["This post is unavailable.", "unavailable"],
  ];
  for (const [text, kind] of phrases) {
    const result = normalizeTweet({__typename: "TweetTombstone", tombstone: {text: {text}}}, "123");
    assert.equal(result.notice.kind, kind);
    assert.equal(result.full_text, undefined);
  }
  for (const [reason, kind] of [["NsfwLoggedOut", "age-restricted"], ["NsfwViewerHasNoStatedAge", "age-restricted"]]) {
    assert.equal(normalizeTweet({__typename: "TweetUnavailable", reason}, "123").notice.kind, kind);
  }
});

test("soft interventions preserve informational labels on visible tweets", () => {
  for (const [text, kind] of [
    ["Manipulated media", "manipulated-media"],
    ["This post contains misleading information", "misleading-information"],
    ["Made with AI", null],
  ]) {
    const result = normalizeTweet({
      __typename: "TweetWithVisibilityResults",
      tweet: {rest_id: "123", legacy: {full_text: "Visible body"}},
      softInterventionPivot: {text: {text}},
    });
    assert.equal(result.notice?.kind ?? null, kind);
    if (!kind) assert.equal(result.labels.ai_generated, true);
    assert.equal(result.full_text, "Visible body");
  }
});

test("a display range distinguishes reply context from intentional leading mentions", () => {
  const entities = {user_mentions: [
    {screen_name: "alice", indices: [0, 6]}, {screen_name: "bob", indices: [7, 11]},
    {screen_name: "carol", indices: [12, 18]},
  ]};
  const legacy = {
    full_text: "@alice @bob @carol thanks",
    display_text_range: [12, 25],
    in_reply_to_screen_name: "alice",
    entities,
  };
  const reply = normalizeTweet({rest_id: "5", legacy: {...legacy, in_reply_to_status_id_str: "4"}});
  assert.equal(reply.reply_text_start, 12);
  assert.deepEqual(reply.reply_to.map(({screen_name}) => screen_name), ["alice", "bob"]);
  assert.equal(reply.full_text.slice(reply.reply_text_start), "@carol thanks");
  assert.deepEqual(normalizeTweet({rest_id: "5", legacy: {...legacy, display_text_range: [0, 25]}}).reply_to, []);
  assert.equal(normalizeTweet({rest_id: "6", legacy: {full_text: "RT @alice: thanks"}}).manual_retweet, "alice");
});

test("a denied twitter operation leaves the same session available for another operation", async (context) => {
  resetSessionRotation();
  const sessions = [{label: "operation-test", authToken: "test", ct0: "test"}];
  context.mock.method(globalThis, "fetch", async (url) => url.pathname === "/TweetResultByRestId"
    ? Response.json({errors: [{code: 64}]}, {status: 403})
    : Response.json({translationState: "Success"}));
  await assert.rejects(twitterJson(sessions, new URL("https://api.x.com/TweetResultByRestId"), {name: "TweetResultByRestId"}), /403/);
  const translated = await twitterJson(sessions, new URL("https://api.x.com/translateTweet"), {name: "translation"});
  assert.equal(translated.translationState, "Success");
  resetSessionRotation();
});

test("authenticated post requests use a configured session and fall back when it fails", async () => {
  resetSessionRotation();
  const originalFetch = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    seen.push(url.hostname);
    if (url.hostname === "api.x.com") {
      return new Response(JSON.stringify({ errors: [{ code: 32, message: "Could not authenticate you" }] }), {
        status: 401,
      });
    }
    if (url.hostname === "cdn.syndication.twimg.com") {
      return Response.json({
        __typename: "Tweet",
        id_str: "123",
        text: "Syndication fallback",
        user: { name: "Ada", screen_name: "ada" },
      });
    }
    throw new Error(`unexpected fetch: ${url.href}`);
  };

  try {
    const response = await handleRequest(
      new Request("https://x.com.coolsite.cv/ada/status/123", {
        headers: { "user-agent": "Discordbot/2.0" },
      }),
      { X_AUTH_4: "dead-token", X_CT0_4: "dead-ct0" },
    );
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /Syndication fallback/);
    assert.ok(seen.includes("api.x.com"));
    assert.ok(seen.includes("cdn.syndication.twimg.com"));
  } finally {
    globalThis.fetch = originalFetch;
    resetSessionRotation();
  }
});

test("government verification takes precedence over blue verification", () => {
  const user = normalizeUser({
    rest_id: "1",
    core: { name: "NASA", screen_name: "NASA" },
    verification: {verified: true, verified_type: "Government"},
    is_blue_verified: true,
    verification_info: {
      reason: { description: { text: "This account is verified because it is a government account." } },
    },
    relationship_counts: { followers: 10, following: 2 },
    tweet_counts: { tweets: 3 },
  });
  assert.equal(user.highlighted_label.user_label_type, "GovernmentLabel");
  assert.equal(user.followers_count, 10);
  assert.equal(user.statuses_count, 3);
  assert.deepEqual(userBadges(user), [EMOJI.government]);
  assert.deepEqual(userBadges(normalizeUser({
    is_blue_verified: true,
    verification: {verified_type: "Business"},
  })), [EMOJI.business]);
  assert.deepEqual(userBadges(normalizeUser({is_blue_verified: true})), [EMOJI.verified]);
  assert.deepEqual(userBadges(normalizeUser({
    is_blue_verified: true,
    affiliates_highlighted_label: {label: {description: "Square", userLabelType: "BusinessLabel"}},
  })), [EMOJI.verified]);
});

test("translator badges distinguish explicit volunteers, moderators, and regular status", () => {
  for (const translator_type of ["none", "None"]) {
    assert.deepEqual(userBadges(normalizeUser({profile_translation: {translator_type}})), []);
  }
  assert.deepEqual(userBadges(normalizeUser({
    legacy: {is_translator: true, translator_type: "regular"},
  })), [EMOJI.translator]);
  assert.deepEqual(userBadges(normalizeUser({
    profile_translation: {translator_type: "moderator"},
  })), [EMOJI.translatorModerator]);
  assert.deepEqual(userBadges(normalizeUser({
    profile_translation: {translator_type: "regular"},
  })), [EMOJI.globe]);
});
