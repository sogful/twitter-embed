import assert from "node:assert/strict";
import test from "node:test";
import { Image } from "imagescript";
import {
  compactPost,
  intentComponentEmbed,
  postComponentEmbed,
  profileComponentEmbed,
} from "../src/preview/embeds.js";
import { handleRequest, parseSyndicationProfile, resolveTarget } from "../src/index.js";
import { normalizeSyndicationTweet, normalizeTweet, normalizeUser, profilePageIdentity, profilePageTweets } from "../src/twitter/normalize.js";
import {parsePublicArticle} from "../src/twitter/publicpages.js";
import { specializedPreview } from "../src/preview/pages.js";
import { fillCommunityNames } from "../src/twitter/communities.js";

function target(value) {
  return resolveTarget(new URL(value));
}

function discordRequest(value) {
  return new Request(value, {
    headers: { "user-agent": "Discordbot/2.0 (+https://discordapp.com)" },
  });
}

function getComponentEmbed(html) {
  const match = html.match(
    /<script id="discord:component-embed" type="application\/json">([\s\S]*?)<\/script>/,
  );
  assert.ok(match, "expected a server-rendered component embed");
  assert.ok(new TextEncoder().encode(match[1]).byteLength <= 3_000);
  return JSON.parse(match[1]).component;
}

function countComponents(component) {
  return (
    1 +
    (component.components ?? []).reduce((count, child) => count + countComponents(child), 0) +
    (component.accessory ? countComponents(component.accessory) : 0)
  );
}

test("post routes include status, legacy statuses, and home post_id links", () => {
  assert.deepEqual(target("https://x.com/alice/status/123"), { type: "post", id: "123" });
  assert.deepEqual(target("https://twitter.com/alice/statuses/456/photo/1"), {type: "post", id: "456", mediaOnly: true, mediaIndex: 1});
  assert.deepEqual(target("https://x.com.coolsite.cv/home?post_id=789"), { type: "post", id: "789" });
  assert.deepEqual(target("https://x.com/i/web/status/123"), { type: "post", id: "123" });
});

test("tweet media routes split galleries and serve later entries as native media", async (context) => {
  const mediaDetails = Array.from({length: 20}, (_, index) => ({
    type: "photo", media_url_https: `https://pbs.twimg.com/media/item${index + 1}.jpg`,
  }));
  mediaDetails[0] = {type: "video", media_url_https: "https://pbs.twimg.com/media/poster.jpg",
    video_info: {variants: [{content_type: "video/mp4", url: "https://video.twimg.com/first.mp4"}]}};
  let sensitive = false;
  context.mock.method(globalThis, "fetch", async (input) => {
    assert.equal(new URL(input).hostname, "cdn.syndication.twimg.com");
    return Response.json({id_str: "456", text: "Do not display me", mediaDetails, possibly_sensitive: sensitive,
      photos: mediaDetails.slice(1).map(({media_url_https}) => ({url: media_url_https}))});
  });
  const base = "https://x.com.coolsite.cv/alice/status/456";
  const gallery = await handleRequest(discordRequest(base + "/photo"));
  const {components} = getComponentEmbed(await gallery.text());
  assert.deepEqual(components.map(({type, items}) => [type, items.length]), [[12, 9], [12, 1]]);
  assert.equal(components[0].items[0].media.url, "https://video.twimg.com/first.mp4");
  assert.equal(components[1].items[0].media.url, "https://pbs.twimg.com/media/item10.jpg");
  for (const [path, image] of [
    ["/video/1", "https://video.twimg.com/first.mp4"],
    ["/media/15", "https://pbs.twimg.com/media/item15.jpg"],
    ["/media/20", "https://pbs.twimg.com/media/item20.jpg"],
  ]) {
    const response = await handleRequest(discordRequest(base + path));
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), image);
  }
  assert.equal((await handleRequest(discordRequest(base + "/media/21"))).status, 404);
  sensitive = true;
  const response = await handleRequest(discordRequest(base + "/media/15"));
  const [spoiler] = getComponentEmbed(await response.text()).components;
  assert.deepEqual(spoiler.items, [{media: {url: "https://pbs.twimg.com/media/item15.jpg"}, spoiler: true}]);
});

test("full tweets split galleries and link to remaining attachments", () => {
  const photos = Array.from({length: 20}, (_, index) => ({url: `https://pbs.twimg.com/media/item${index + 1}.jpg`}));
  const tweet = {id_str: "123", text: "Photos", user: {screen_name: "alice"}, photos};
  const url = "https://x.com/i/status/123";
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", url));
  assert.deepEqual(component.components.filter(({type}) => type === 12).map(({items}) => items.length), [9, 1]);
  assert.ok(component.components.some(({content}) => content?.includes(`[View all media](${url})`)));
});

test("tweet threads only add a footer when there are more entries", () => {
  const tweet = {id_str: "123", text: "A short reply", user: {screen_name: "alice"}, reply_count: 0};
  const ancestors = [{id_str: "122", text: "Parent tweet", user: {screen_name: "bob"}}];
  const url = "https://x.com/i/status/123";
  const footer = (post, conversation) => JSON.parse(postComponentEmbed(post, "123", url, null, conversation))
    .component.components.some(({content}) => content === `-# [Show more](${url})`);
  assert.equal(footer(tweet, {ancestors}), false);
  assert.equal(footer({...tweet, reply_count: 1}, {ancestors, showReplies: true}), true);
  const replies = Array.from({length: 6}, (_, index) => ({...ancestors[0], id_str: String(200 + index)}));
  assert.equal(footer(tweet, {replies}), true);
});

test("documented post web intents resolve to their source post", () => {
  assert.deepEqual(
    target("https://x.com/intent/tweet?in_reply_to=123"),
    { type: "post", id: "123" },
  );
  assert.deepEqual(
    target("https://x.com/intent/retweet?tweet_id=456"),
    { type: "post", id: "456" },
  );
  assert.deepEqual(
    target("https://x.com/intent/like?tweet_id=789"),
    { type: "post", id: "789" },
  );
  const share = target("https://twitter.com/share?text=hello&url=https%3A%2F%2Fexample.com");
  assert.equal(share.action, "tweet");
  assert.equal(share.text, "hello\nhttps://example.com");
});

test("tweet timeline tabs and languages resolve without changing the original URL", async () => {
  for (const [path, type] of [
    ["/alice", "profile"], ["/i/user/123", "profile"],
    ["/alice/lists/my-list", "list"], ["/i/lists/123", "list"], ["/i/communities/123", "community"],
  ]) {
    const base = "https://pawx.eu.cc" + path;
    assert.equal(target(base).tab, undefined);
    for (const suffix of ["/tweets", "/posts", "?tweets", "?posts"]) {
      const request = new Request(base + suffix);
      assert.equal(target(request.url).type, type);
      assert.equal(target(request.url).tab, "tweets");
      assert.equal((await handleRequest(request)).headers.get("location"), "https://x.com" + path);
    }
  }
  for (const suffix of ["/with_replies", "/replies", "/media"]) {
    assert.equal(target("https://x.com/alice" + suffix).tab, suffix === "/with_replies" ? "replies" : suffix.slice(1));
    assert.equal(target("https://x.com/i/user/123" + suffix).type, "profile");
  }
  const base = "https://x.com/alice/status/123";
  for (const suffix of ["/en", "?en", "/English", "?English", "/photo/1/en"]) {
    assert.equal(target(base + suffix).language, "en");
    const redirect = await handleRequest(new Request(base + suffix));
    assert.equal(redirect.headers.get("location"), suffix.includes("photo") ? base + "/photo/1" : base);
  }
  assert.equal(target(base + "?Spanish").language, "es");
  assert.equal(target(base + "/replies/en").replies, "relevance");
  assert.equal(target(base + "?en=tracking").language, undefined);
});

test("reply aliases select the X ranking mode and leave plain posts unchanged", () => {
  const base = "https://x.com/alice/status/123";
  const modes = {
    recency: "recency", recent: "recency", recents: "recency",
    likes: "likes", liked: "likes", relevant: "relevance", relevancy: "relevance",
  };
  for (const [alias, mode] of Object.entries(modes)) {
    assert.equal(target(base + "?sort_replies=" + alias).replies, mode);
  }
  for (const suffix of ["/replies", "?replies", "/comments", "?comments"]) {
    assert.equal(target(base + suffix).replies, "relevance");
  }
  assert.equal(target(base).replies, undefined);
  assert.equal(target(base + "?sort_replies=other").replies, undefined);
  assert.equal(target(base + "#comments").replies, undefined);
});

test("specialized paths reach their own preview and other subpages use upstream metadata", () => {
  const site = "https://x.com";
  const types = {
    "/i/conferences-test": "conferences",
    "/i/branded_likes_preview": "branded-likes",
    "/i/chat/group_join/g12345/example": "chat-invite",
    "/i/xchat_group_join/g12345/example": "chat-invite",
    "/i/communities/123": "community",
    "/i/communities/123/about": "community",
    "/i/communities/123/moderators": "community",
    "/i/communities/123/members": "community",
    "/i/lists/123": "list",
    "/alice/lists/example": "list",
    "/alice/about": "about-user",
    "/alice/followers": "user-list",
    "/alice/status/123/reposts": "user-list",
    "/alice/media": "profile",
    "/tos": "page",
  };
  for (const [path, type] of Object.entries(types)) assert.equal(target(site + path).type, type);
});

test("profile links and user web intents resolve by handle or user id", () => {
  assert.deepEqual(target("https://x.com/@alice"), { type: "profile", username: "alice" });
  assert.deepEqual(
    target("https://x.com/intent/follow?screen_name=alice"),
    { type: "profile", username: "alice" },
  );
  assert.deepEqual(
    target("https://x.com/intent/user?user_id=123"),
    { type: "profile", userId: "123" },
  );
  assert.deepEqual(target("https://x.com/i/user/123"), { type: "profile", userId: "123" });
});

test("source URL overrides only accept known X hosts", () => {
  assert.deepEqual(
    target("https://x.com.coolsite.cv/?url=https%3A%2F%2Fx.com%2Fhome%3Fpost_id%3D123"),
    { type: "post", id: "123" },
  );
  assert.equal(target("https://x.com.coolsite.cv/?url=https%3A%2F%2Fevil.example%2F123"), null);
  assert.equal(target("https://x.com.coolsite.cv/home?post_id=javascript%3Aalert(1)"), null);
});

test("browser requests redirect to the equivalent X URL", async () => {
  const direct = await handleRequest(
    new Request("https://x.com.coolsite.cv/alice/status/123?src=share&ref=test&a=1&s=20&t=token&utm_source=share&S=21"),
  );
  assert.equal(direct.status, 302);
  assert.equal(
    direct.headers.get("location"),
    "https://x.com/alice/status/123?ref=test",
  );
  assert.equal(direct.headers.get("cache-control"), "no-store");

  const wrapped = await handleRequest(
    new Request(
      `https://x.com.coolsite.cv/?url=${encodeURIComponent("https://twitter.com/intent/like?tweet_id=456&src=share&s=20&a=1")}`,
    ),
  );
  assert.equal(wrapped.status, 302);
  assert.equal(wrapped.headers.get("location"), "https://x.com/intent/like?tweet_id=456");
});

test("component payloads stay within Discord limits and escape script-closing text", () => {
  const json = profileComponentEmbed(
    {
      user: {
        name: "</script> Alice",
        screen_name: "alice",
        description: "Profile text ".repeat(1_000),
      },
      tweets: [],
    },
    { username: "alice" },
    "#336699",
  );
  const component = JSON.parse(json).component;

  assert.ok(new TextEncoder().encode(json).byteLength <= 3_000);
  assert.ok(countComponents(component) <= 40);
  assert.equal(component.accent_color, 0x336699);
  assert.equal(json.includes("</script>"), false);
  assert.match(JSON.stringify(component), /… \[Show more\]\(https:\/\/x\.com\/alice\)/);

  const intent = JSON.parse(
    intentComponentEmbed({
      action: "tweet",
      originalUrl: "https://x.com/intent/tweet",
    }),
  ).component;
  assert.equal(intent.type, 17);
  assert.deepEqual(intent.components[0], {type: 9, components: [{type: 10, content: "## Write a tweet"}],
    accessory: {type: 2, style: 5, label: "Open on twitter", url: "https://x.com/intent/tweet"}});
});

test("profile syndication data parses the account matching the timeline header", () => {
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        headerProps: { screenName: "alice" },
        timeline: {
          entries: [
            {
              type: "tweet",
              content: {
                tweet: {
                  id_str: "456",
                  text: "hello",
                  user: { screen_name: "alice", name: "Alice" },
                },
              },
            },
            {
              type: "tweet",
              content: {
                tweet: {
                  id_str: "123",
                  text: "quoted",
                  user: { screen_name: "other", name: "Other" },
                },
              },
            },
          ],
        },
      },
    },
  })}</script>`;

  const result = parseSyndicationProfile(html);
  assert.equal(result.user.screen_name, "alice");
  assert.equal(result.tweets.length, 2);
  assert.equal(result.latestTweetId, "456");
});

test("profile post timestamps link to the original X post", () => {
  const component = JSON.parse(
    profileComponentEmbed(
      {
        user: { name: "Alice", screen_name: "alice" },
        tweets: [
          {
            id_str: "456",
            created_at: "2022-09-10T00:00:00.000Z",
            text: "Pinned post",
            pinned: true,
            user: { name: "Alice", screen_name: "alice" },
          },
        ],
      },
      { username: "alice" },
      null,
    ),
  ).component;
  const text = component.components
    .flatMap((child) => child.components ?? [child])
    .filter((child) => child.type === 10)
    .map((child) => child.content)
    .join("\n");
  const postLinks = [...text.matchAll(/\[([^\]]+)\]\(([^)]+)\)/g)]
    .filter((match) => match[2] === "https://x.com/i/status/456")
    .map((match) => match[1]);

  assert.ok(postLinks.some((label) => /\d{4}/.test(label)));
  assert.equal(postLinks.length, 1);
});

test("profile activity displays full totals and the daily rate below follower counts", (context) => {
  context.mock.timers.enable({apis: ["Date"], now: new Date("2020-01-11T00:00:00Z")});
  const user = normalizeUser({legacy: {
    screen_name: "alice", created_at: "2020-01-01T00:00:00Z",
    friends_count: 1, followers_count: 2, statuses_count: 117250, favourites_count: 558222,
  }});
  const render = (profile) => JSON.parse(profileComponentEmbed({user: profile}, {username: "alice"}))
    .component.components[0].components[0].content;
  assert.match(render(user), /Followers\]\(https:\/\/x\.com\/alice\/followers\)\n-# 117,250 tweets \(~11725\/d\), 558,222 likes$/);
  assert.match(render({...user, created_at: undefined, favourites_count: 0}), /-# 117,250 tweets, 0 likes$/);
  assert.match(render({...user, statuses_count: undefined}), /-# 558,222 likes$/);
  assert.doesNotMatch(render({...user, statuses_count: undefined, favourites_count: undefined}), /tweets|likes/);
});

test("profile fallbacks fill missing likes without replacing primary totals", async (context) => {
  const user = {id_str: "42", screen_name: "alice", statuses_count: 120, followers_count: 2};
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {pageProps: {headerProps: {screenName: "alice"}, timeline: {
      entries: [{type: "tweet", content: {tweet: {id_str: "123", user}}}],
    }}},
  })}</script>`;
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    if (url.hostname === "syndication.twitter.com") return new Response(html);
    assert.equal(url.href, "https://api.fxtwitter.com/2/profile/id%3A42?about_account=1");
    return Response.json({code: 200, user: {id: "42", screen_name: "alice", statuses: 999, likes: 734}});
  });
  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/alice"));
  const {components} = getComponentEmbed(await response.text());
  assert.match(components[0].components[0].content, /Followers\]\(https:\/\/x\.com\/alice\/followers\)\n-# 120 tweets, 734 likes/);
});

test("relay posts without a date use their linked snowflake timestamp", () => {
  const id = "2131178182279930231";
  const card = compactPost({id_str: id, user: {screen_name: "example_"}, text: "a post"});
  assert.match(card.content, /@example\\_/);
  assert.match(card.content, /\[Dec 11, 2026 [^\]]+\]\(https:\/\/x\.com\/i\/status\/2131178182279930231\)/);
});

test("relay timeline posts keep their body, precise date, counts, and photo", () => {
  const id = "1921883035785383949";
  const tweet = normalizeTweet({
    rest_id: id,
    details: {full_text: "community post https://t.co/media", created_at_ms: 1747047597000},
    counts: {bookmark_count: 2},
    legacy: {entities: {}},
    media_entities2: [{
      type: "photo",
      indices: [15, 33],
      media_url_https: "https://pbs.twimg.com/media/example.jpg",
    }],
  });
  const card = compactPost(tweet);
  assert.equal(card.accessory.media.url, "https://pbs.twimg.com/media/example.jpg");
  assert.match(card.components[0].content, /community post/);
  assert.match(card.components[0].content, /<:bk:[\d]+> 2/);
  assert.doesNotMatch(card.components[0].content, /t\.co/);
});

test("community note previews render the upstream post and note translations", () => {
  const tweet = normalizeTweet({
    rest_id: "123",
    legacy: {full_text: "本文"},
    grok_translated_post_with_availability: {
      data: {translation: "translated post", destination_language: "en"},
    },
    birdwatch_pivot: {
      subtitle: {text: "注記"},
      note: {
        grok_translated_community_note_with_availability: {
          data: {translation: "translated note", destination_language: "en"},
        },
      },
    },
  });
  const json = postComponentEmbed(tweet, "123", "https://x.com/i/web/status/123");
  assert.equal(json.match(/Translated to English/g)?.length, 2);
  assert.match(json, /translated post/);
  assert.match(json, /translated note/);
});

test("a shortened tweet links to itself and a shortened quote links to the quoted post", () => {
  const text = "Long public text ".repeat(200);
  const tweet = {
    id_str: "123",
    user: {screen_name: "alice"},
    text,
    quoting: {id_str: "456", user: {screen_name: "bob"}, text},
  };
  const payload = postComponentEmbed(tweet, "123", "https://x.com/alice/status/123");
  assert.ok(Buffer.byteLength(payload) <= 3000);
  assert.ok(Buffer.byteLength(payload) >= 2975);
  assert.match(payload, /… \[Show more\]\(https:\/\/x\.com\/i\/status\/123\)/);
  assert.match(payload, /… \[Show more\]\(https:\/\/x\.com\/i\/status\/456\)/);

  const original = "This tweet already ends with…";
  const compact = compactPost({id_str: "123", text: original});
  assert.match(compact.content, /already ends with…/);
  assert.doesNotMatch(compact.content, /Show more/);
});

test("guest aliases preserve tweet tabs while rewriting twitter links", async () => {
  const base = "https://x.com.coolsite.cv/alice/status/123";
  for (const alias of ["?nitter", "/nitter", "/guest", "/anon", "/anonymous"]) {
    assert.deepEqual(target(base + alias), {type: "post", id: "123", guest: true});
  }
  const request = new Request(base + "/replies/guest?sort_replies=liked&s=20&src=share&a=1");
  const redirect = await handleRequest(request);
  assert.equal(redirect.headers.get("location"), "https://ruf.st/alice/status/123?sort_replies=likes");
  const tweet = {
    id_str: "123",
    user: {screen_name: "alice"},
    created_at: "2026-01-01T10:00:00Z",
    text: "@bob https://twitter.com/bob https://example.org/",
    photos: [{url: "https://pbs.twimg.com/media/photo.jpg"}],
    reply_count: 1,
  };
  const payload = postComponentEmbed(tweet, "123", base, null, {}, true);
  assert.doesNotMatch(payload, /https:\/\/(?:x|twitter)\.com/);
  assert.match(payload, /https:\/\/ruf\.st\/i\/status\/123/);
  assert.match(payload, /https:\/\/ruf\.st\/intent\/tweet\?in_reply_to=123/);
  assert.match(payload, /https:\/\/ruf\.st\/bob/);
  assert.match(payload, /https:\/\/example\.org\//);
  assert.match(payload, /https:\/\/pbs\.twimg\.com\/media\/photo\.jpg/);
});

test("tweet formatting neutralizes markdown but preserves generated links and timestamp neighbors", () => {
  const post = compactPost({
    id_str: "123", user: {screen_name: "alice_"}, created_at: "2026-01-01T10:00:00Z",
    text: "# heading\n> quote\n**bold** [fake](https://example.org/) @bob_",
  });
  assert.match(post.content, /\[@alice_\]\(https:\/\/x\.com\/alice_\) · \[[^\]]+\]\(https:\/\/x\.com\/i\/status\/123\)/);
  assert.ok(post.content.includes("\u200b# heading"));
  assert.ok(post.content.includes("\\> quote"));
  assert.ok(post.content.includes("\\*\\*bold\\*\\* \\[fake\\]"));
  assert.match(post.content, /\[@bob_\]\(https:\/\/x\.com\/bob_\)/);
});

test("warning-marked media is spoilered and a quote uses just one side thumbnail", () => {
  const photo = "https://pbs.twimg.com/media/photo.jpg";
  const quote = "https://pbs.twimg.com/media/quote.jpg";
  const tweet = {
    id_str: "123", user: {screen_name: "alice"}, text: "Post",
    mediaDetails: [{media_url_https: photo, ext_sensitive_media_warning: {other: true}}],
    quoting: {
      id_str: "456", user: {screen_name: "bob"}, text: "A quote", possibly_sensitive: true,
      photos: [{url: quote}, {url: "https://pbs.twimg.com/media/extra.jpg"}],
    },
  };
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", "https://x.com/alice/status/123"));
  const galleries = component.components.filter(({type}) => type === 12);
  assert.deepEqual(galleries.map(({items}) => items), [[{media: {url: photo}, spoiler: true}]]);
  const thumbnail = component.components.find(({accessory}) => accessory?.media.url === quote).accessory;
  assert.equal(thumbnail.spoiler, true);
});

test("syndication quotes retain their complete text and playable video when they fit", () => {
  const url = "https://video.twimg.com/example.mp4";
  const text = "Quoted &amp; intact. ".repeat(24) + "End of quote.";
  const raw = {id_str: "123", user: {screen_name: "alice", name: "Alice &amp; Co"},
    text: "A &amp; B, Caf&eacute;, &#x1f431; and &gt; symbols",
    quoted_tweet: {id_str: "456", user: {screen_name: "bob"}, text,
      mediaDetails: [{type: "video", media_url_https: "https://pbs.twimg.com/media/preview.jpg",
        video_info: {variants: [{content_type: "video/mp4", url}]}}]}};
  const render = (tweet) => JSON.parse(postComponentEmbed(normalizeSyndicationTweet(tweet), "123", "https://x.com/i/status/123"))
    .component.components;
  const components = render(raw);
  assert.match(components[0].content, /Alice & Co[\s\S]*A & B, Café, 🐱 and \\> symbols/);
  assert.ok(components.some(({content}) => content?.includes("End of quote.")));
  assert.ok(components.some(({items}) => items?.some(({media}) => media.url === url)));
  const crowded = render({...raw, text: "Long focal tweet. ".repeat(240)});
  assert.ok(crowded.some(({content}) => content?.includes("@bob")));
  assert.ok(crowded.some(({items}) => items?.some(({media}) => media.url === url)));
});

test("visibility limitation and author deletion render distinct parenthesized notices", () => {
  const tweet = normalizeTweet({
    __typename: "TweetWithVisibilityResults",
    tweet: {rest_id: "123", legacy: {full_text: "Post text"}},
    softInterventionPivot: {
      softInterventionDisplayType: "Fosnr",
      text: {text: "This Post may violate X’s rules against Abuse."},
    },
  });
  const url = "https://x.com/i/web/status/123";
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", url));
  assert.match(component.components[0].content, /\*\*<:in:1581429708971835403> Visibility Limited\*\*/);
  assert.ok(component.components[0].content.includes(
    "-# (This Post may violate X’s rules against Abuse. [Learn more](https://help.x.com/rules-and-policies/enforcement-options))",
  ));
  const deleted = normalizeTweet({__typename: "TweetUnavailable", reason: "Deleted"}, "123");
  const notice = JSON.parse(postComponentEmbed(deleted, "123", url)).component.components[0].content;
  assert.equal(notice,
    "-# (This tweet was deleted by the tweet author. [Learn more](https://help.x.com/rules-and-policies/notices-on-x))");
});

test("content warnings and disclosure badges appear in the requested format", () => {
  const url = "https://x.com/i/status/123";
  const restricted = normalizeTweet({__typename: "TweetUnavailable", reason: "NsfwViewerHasNoStatedAge"}, "123");
  const warning = JSON.parse(postComponentEmbed(restricted, "123", url)).component.components[0].content;
  assert.equal(warning, "-# <:in:1581429708971835403> (Content warning: This tweet's media is marked as sensitive by Twitter or the author.)");
  const post = normalizeTweet({rest_id: "123", legacy: {full_text: "Body"}, content_disclosure: {
    ai_generated_disclosure: {has_ai_generated_media: true},
    advertising_disclosure: {is_paid_promotion: true},
  }});
  const parts = JSON.parse(postComponentEmbed(post, "123", url)).component.components;
  assert.match(parts[0].content, /Body\n-# <:ai:1582140732934717441> Made with AI\n-# <:pm:1582140735375806485> Paid partnership$/);
});

test("protected tweets render one notice with archive links to the original URL", async (context) => {
  context.mock.method(globalThis, "fetch", async (input) => {
    assert.equal(new URL(input).hostname, "cdn.syndication.twimg.com");
    return Response.json({__typename: "TweetUnavailable", reason: "Protected"});
  });
  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/alice/status/123?test"));
  const {components} = getComponentEmbed(await response.text());
  assert.deepEqual(components.map(({content}) => content), [
    "-# You’re unable to view this post because this account owner limits who can view their posts. " +
    "You could try checking: [Wayback Machine](https://web.archive.org/web/*/https://x.com/alice/status/123) | " +
    "[Archive.is](https://archive.is/https://x.com/alice/status/123) | " +
    "[Ghost Archive](https://ghostarchive.org/search?term=https%3A%2F%2Fx.com%2Falice%2Fstatus%2F123)",
  ]);
});

test("a timeline skips a cut tweet with no usable excerpt and keeps photo-only posts", () => {
  const tweet = {
    id_str: "123", user: {screen_name: "alice"},
    text: "https://t.co/link and three more words",
    entities: {urls: [{
      url: "https://t.co/link", display_url: "example.com/a-long-path",
      expanded_url: "https://example.com/a-long-path",
    }]},
  };
  assert.equal(compactPost(tweet, {maxLength: 24, requireBody: true}), null);
  const photo = compactPost({
    id_str: "124", user: tweet.user, photos: [{url: "https://pbs.twimg.com/media/photo.jpg"}],
  }, {requireBody: true});
  assert.equal(photo.accessory.media.url, "https://pbs.twimg.com/media/photo.jpg");
});

test("manual retweets keep the retweeter separate from the original author", () => {
  const tweet = normalizeTweet({
    rest_id: "123",
    user: {name: "Cool guy!", screen_name: "cool"},
    legacy: {full_text: "RT @Shinaxite_: didi", entities: {user_mentions: [{screen_name: "Shinaxite_", name: "Shinaxite"}]}},
  });
  const preview = compactPost(tweet);
  assert.match(preview.content, /\[@cool\]\(https:\/\/x\.com\/cool\) retweeted/);
  assert.match(preview.content, /\*\*Shinaxite\*\* \[@Shinaxite_\]/);
  assert.doesNotMatch(preview.content, /Cool guy|RT @/);
  assert.match(preview.content, /didi/);
});

test("list-style retweets read the original tweet from the plural legacy result", () => {
  const tweet = normalizeTweet({
    rest_id: "123",
    user: {name: "Polt", screen_name: "PoltLeafs"},
    legacy: {
      full_text: "RT @Fortnite: Chat, Mastery Monday is BACK…",
      retweeted_status_results: {result: {
        rest_id: "456",
        user: {name: "Fortnite", screen_name: "Fortnite"},
        legacy: {full_text: "Chat, Mastery Monday is BACK tomorrow!"},
      }},
    },
  });
  const content = compactPost(tweet).content;
  assert.match(content, /\[@PoltLeafs\]\(https:\/\/x\.com\/PoltLeafs\) retweeted/);
  assert.match(content, /\*\*Fortnite\*\* \[@Fortnite\]/);
  assert.match(content, /https:\/\/x\.com\/i\/status\/456/);
  assert.match(content, /BACK tomorrow!/);
  assert.doesNotMatch(content, /\[@Fortnite\]\(https:\/\/x\.com\/Fortnite\) retweeted/);
});

test("a community id resolves to a label above the author in full and compact tweets", async () => {
  const tweet = normalizeTweet({
    rest_id: "123",
    user: {name: "Alice", screen_name: "alice"},
    legacy: {full_text: "hello"},
    community_results: {result: {id_str: "456"}},
  });
  let calls = 0;
  await fillCommunityNames([tweet, {...tweet}], (query, args) => {
    assert.equal(query, "CommunityByRestId");
    assert.deepEqual(args, {communityId: "456"});
    calls += 1;
    return {community_results_by_rest_id: {result: {name: "Geometry Dash"}}};
  });
  assert.equal(calls, 1);
  assert.match(compactPost(tweet).content, /-# <:us:\d+> Geometry Dash\n-# \*\*Alice\*\*/);
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", "https://x.com/alice/status/123"));
  assert.match(component.components[0].content, /^-# <:us:\d+> Geometry Dash\n\*\*Alice\*\*/);
});

test("profile text and spotlight addresses preserve at most two line breaks", () => {
  const profile = {user: {
    screen_name: "alice",
    description: "first\n\n\n \t\nsecond",
    location: "here\r".padEnd(150, "\r") + "there",
  }, locationSpotlight: {address: "floor one\r\n\r\n \r\nfloor two"}};
  const {component} = JSON.parse(profileComponentEmbed(profile, {username: "alice"}, null));
  const lines = component.components.flatMap(item => item.components ?? [item])
    .filter(item => item.type === 10).map(item => item.content).join("\n");
  assert.match(lines, /first\n\nsecond/);
  assert.match(lines, /here\n\n-# there/);
  assert.match(lines, /-# floor one\n\n-# floor two/);
  assert.doesNotMatch(lines, /\n{3}|\r/);
});

test("profile layouts keep media thumbnails when the full post metrics exceed the budget", () => {
  const user = {screen_name: "alice", location: "𝅙\r\r\rHere\u2028There\r\r𝅙", description: "Bio ".repeat(185)};
  const tweets = ["123", "456"].map((id, index) => ({
    id_str: id, user, pinned: index === 0, text: "Post text ".repeat(40),
    photos: [{url: "https://pbs.twimg.com/media/" + id + ".jpg"}],
    reply_count: 10, retweet_count: 11, favorite_count: 12, bookmark_count: 13, view_count: 14,
  }));
  const {component} = JSON.parse(profileComponentEmbed({user, tweets}, {username: "alice"}));
  assert.equal(component.components.filter((item) => item.type === 9 && item.accessory?.media?.url.includes("/media/")).length, 2);
  const text = component.components.flatMap((item) => item.components ?? [item]).map((item) => item.content).join("\n");
  assert.match(text, /Here\n-# There/);
  assert.doesNotMatch(text, /𝅙/);
  for (const id of ["123", "456"]) {
    assert.ok(text.includes("[10](https://x.com/intent/tweet?in_reply_to=" + id + ")"));
    assert.ok(text.includes("[11](https://x.com/intent/retweet?tweet_id=" + id + ")"));
    assert.ok(text.includes("[12](https://x.com/intent/like?tweet_id=" + id + ")"));
  }
});

test("profile facts and the location spotlight keep priority when the biography nearly fills the embed", () => {
  const user = {screen_name: "alice", description: "Biography ".repeat(510), location: "Profile location",
    followers_count: 123, friends_count: 456, created_at: "2021-03-01"};
  const profile = {
    user, locationSpotlight: {address: "Spotlight address", url: "https://example.com"},
    tweets: [{id_str: "123", user, text: "Optional timeline text"}],
  };
  const payload = profileComponentEmbed(profile, {username: "alice"});
  const text = JSON.parse(payload).component.components.flatMap((item) => item.components ?? [item])
    .map(({content}) => content ?? "").join("\n");
  assert.ok(new TextEncoder().encode(payload).length <= 3000);
  assert.match(text, /Spotlight address/);
  assert.match(text, /123\*\* Followers/);
  assert.match(text, /Profile location/);
  assert.match(text, /Show more/);
  assert.doesNotMatch(text, /Optional timeline text/);
});

test("a location widget keeps two spacer lines for an invisible multiline address", () => {
  const payload = profileComponentEmbed({
    user: {screen_name: "alice"}, locationSpotlight: {address: "𝅙\r\n ".repeat(90)},
  }, {username: "alice"});
  const {components} = JSON.parse(payload).component;
  assert.equal(components.at(-1).content, "**Location**\n-# 𝅙\n-# 𝅙");
});

test("premium rich text uses twitter's character ranges and keeps raw markdown literal", () => {
  const text = "🌞 bold italic *raw*";
  const tweet = normalizeTweet({
    rest_id: "123",
    note_tweet: {note_tweet_results: {result: {text, richtext: {richtext_tags: [
      {from_index: 2, to_index: 6, richtext_types: ["Bold"]},
      {from_index: 7, to_index: 13, richtext_types: ["Italic"]},
    ]}}}},
  });
  const payload = postComponentEmbed(tweet, "123", "https://x.com/i/web/status/123");
  const {component} = JSON.parse(payload);
  assert.match(component.components[0].content, /🌞 \*\*bold\*\* \*italic\* \\\*raw\\\*/);
});

test("link card previews put the gallery before the domain and linked title", () => {
  const tweet = {
    id_str: "123", user: {screen_name: "alice"},
    text: "Discord: https://t.co/link",
    entities: {urls: [{
      url: "https://t.co/link", display_url: "discord.com/invite/utdr",
      expanded_url: "https://discord.com/invite/utdr",
    }]},
    card_details: {
      title: "Discord - A_link.example!",
      destination: "https://discord.com/invite/utdr",
      image: "https://pbs.twimg.com/card_img/123/art?format=jpg&name=orig",
    },
  };
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", "https://x.com/alice/status/123"));
  const gallery = component.components.findIndex(item => item.type === 12);
  assert.equal(component.components[gallery].items[0].media.url, "https://pbs.twimg.com/card_img/123/art?format=jpg&name=small");
  assert.equal(component.components[gallery + 1].content, "-# discord.com\n-# [Discord - A_link.example!](https://discord.com/invite/utdr)");
  assert.match(component.components[0].content, /Discord: https:\/\/discord\.com\/invite\/utdr/);
});

test("space pages show a roster and tweets use the summary in place of the URL", async () => {
  const id = "1OwxWwQOPlNxQ";
  const route = target("https://x.com/i/spaces/" + id);
  assert.deepEqual(route, {type: "space", id});
  const start = Date.parse("2026-12-14T20:00:00Z");
  const space = {
    id, title: "CloverIsJustice Space", start, state: "Ended", ended_at: String(start + 5243000),
    total_live_listeners: 887, creator_results: {result: {core: {name: "💛Clover💛", screen_name: "clover"}}},
    participants: {speakers: [{user_results: {result: {core: {name: "Speaker", screen_name: "speaker"}}}}]},
  };
  const url = "https://x.com/i/spaces/" + id;
  const result = await specializedPreview({...route, originalUrl: url}, {readSpace: () => space});
  assert.match(result.required[0].content, /ENDED · 1:27:23\n## CloverIsJustice Space\n### Host/);
  assert.match(result.required[0].content, /### Speakers\n\*\*Speaker\*\*/);
  assert.deepEqual(result.footer, []);
  const speakers = Array.from({length: 6}, (_, index) => ({core: {name: `Speaker ${index}`, screen_name: `speaker${index}`}}));
  const larger = await specializedPreview({...route, originalUrl: url}, {
    readSpace: () => ({...space, participants: {speakers}}),
  });
  assert.ok(larger.footer[0].content.includes("[Show more](" + url + ")"));
  const tweet = {id_str: "123", text: url, user: {screen_name: "clover"}, space};
  const parts = JSON.parse(postComponentEmbed(tweet, "123", "https://x.com/i/status/123")).component.components;
  assert.doesNotMatch(parts[0].content, /spaces/);
  assert.ok(parts.some(({content}) => content?.includes("887 tuned in · Dec 14 · 1:27:23")));
});

test("public article records preserve the page cover and publishing tweet stats", () => {
  const raw = {data: {tweet_result_by_rest_id: {rest_id: "456", result: {
    rest_id: "456", counts: {favorite_count: 8}, article: {article_results: {result: {
      rest_id: "123", title: "Article", plain_text: "Body",
      cover_media_results: {result: {media_info: {original_img_url: "https://pbs.twimg.com/media/cover.jpg"}}},
    }}},
  }}}};
  const html = "value:" + JSON.stringify(JSON.stringify(raw));
  const tweet = parsePublicArticle(html, "456");
  assert.equal(tweet.article.text, "Body");
  assert.equal(tweet.article.image, "https://pbs.twimg.com/media/cover.jpg");
  assert.equal(tweet.favorite_count, 8);
  assert.equal(parsePublicArticle(html, "999"), null);
});

test("square summary cards consume only the final matching tweet link", () => {
  const shortcut = "https://t.co/abcd";
  const url = "https://www.twitch.tv/alice";
  const tweet = normalizeSyndicationTweet({
    id_str: "456", text: "Watch live\n" + shortcut + "\n" + shortcut,
    entities: {urls: [{url: shortcut, expanded_url: url}]},
    card: {name: "summary", url: shortcut, binding_values: {
      title: {string_value: "Alice on Twitch"}, description: {string_value: "I stream."},
      thumbnail_image: {image_value: {url: "https://pbs.twimg.com/media/card.png", width: 144, height: 144}},
    }},
  });
  const {components} = JSON.parse(postComponentEmbed(tweet, "456", "https://x.com/i/status/456")).component;
  assert.equal(components[0].content.split(url).length - 1, 1);
  const card = components.find(({accessory}) => accessory?.media.url.includes("card.png"));
  assert.equal(card.components[0].content, "-# twitch.tv\n[Alice on Twitch](" + url + ")\n-# [I stream.](" + url + ")");
  assert.ok(!components.some(({type}) => type === 12));
});

test("standalone article links use the referenced post to build the preview", async () => {
  const url = "https://x.com/i/article/123";
  const article = target(url);
  assert.deepEqual(article, {type: "article", id: "123"});
  assert.deepEqual(target("https://x.com/alice/article/456"), {type: "article", id: "456"});
  const image = "https://pbs.twimg.com/media/article.jpg";
  const result = await specializedPreview({...article, originalUrl: url}, {
    readQuery: (query, params) => {
      assert.equal(query, "ArticleByEntityIdQuery");
      assert.deepEqual(params, {articleEntityId: "123"});
      return {article_result_by_rest_id: {result: {metadata: {tweet_results: {rest_id: "456"}}}}};
    },
    readTweet: (id) => {
      assert.equal(id, "456");
      return {id_str: id, view_count: 740, favorite_count: 8, user: {name: "Alice", screen_name: "alice"},
        article: {id: "123", title: "An article", text: "The opening paragraph", image}};
    },
  });
  assert.equal(result.required[0].items[0].media.url, image);
  assert.equal(result.required[1].content,
    "-# <:tw:1580714581058125865> Article\n### [An article](https://x.com/i/article/123)");
  assert.match(result.required[2].content, /\*\*Alice\*\*\n-# \[@alice\]/);
  assert.match(result.required[3].content, /https:\/\/x.com\/intent\/like\?tweet_id=456/);
  assert.match(result.required[3].content, /> 740/);
  assert.equal(result.required[4].type, 14);
  assert.equal(result.required[5].content, "The opening paragraph");
  const alias = await specializedPreview({...target("https://x.com/alice/article/456"),
    originalUrl: "https://x.com/alice/article/456"}, {
    readQuery: () => null,
    readTweet: (id) => ({id_str: id, article: {id: "123", title: "An article", text: "Full opening", image}}),
  });
  assert.equal(alias.originalUrl, url);
  const post = {
    id_str: "456",
    user: {screen_name: "alice"},
    article: normalizeSyndicationTweet({article: {id: "123", title: "An article", plain_text: "Unformatted fallback",
      cover_media: {media_info: {original_img_url: image}}, content: {
        blocks: [{type: "header-two", text: "A section"}, {type: "unstyled", text: "Bold and link",
          inlineStyleRanges: [{offset: 0, length: 4, style: "BOLD"}], entityRanges: [{offset: 9, length: 4, key: 0}]}],
        entityMap: {0: {type: "LINK", data: {url: "https://example.com/"}}},
      }}}).article,
    text: "Introduction https://t.co/abcd https://x.com/alice/article/456",
    entities: {urls: [{url: "https://t.co/abcd", expanded_url: url}]},
    photos: [{url: image + "?name=large"}],
  };
  const {component} = JSON.parse(postComponentEmbed(post, "456", "https://x.com/alice/status/456"));
  assert.deepEqual(component.components.filter(({type}) => type === 12).flatMap(({items}) => items.map(({media}) => media.url)), [image]);
  assert.equal(component.components[0].content.split("\n").at(-1), "Introduction");
  assert.match(component.components.find(({content}) => content?.includes("An article")).content, /<:tw:1580714581058125865> Article/);
  assert.match(component.components.at(-1).content, /^### A section\n\n\*\*Bold\*\* and \[link\]\(https:\/\/example.com\/\)$/);
  assert.equal(component.components.at(-2).type, 14);
});

test("article aliases use the public tweet cover, full excerpt, and action counts", async (context) => {
  const image = "https://pbs.twimg.com/media/cover.jpg";
  const opening = "This is the full article opening. ".repeat(130);
  const article = {
    rest_id: "123",
    title: "An article",
    preview_text: "This is a short excerpt",
    cover_media: {media_info: {original_img_url: image}},
  };
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    if (url.hostname === "cdn.syndication.twimg.com") {
      assert.equal(url.searchParams.get("id"), "456");
      return Response.json({id_str: "456", article, user: {screen_name: "alice"}});
    }
    assert.equal(url.href, "https://api.fxtwitter.com/status/456");
    return Response.json({tweet: {id: "456", views: 740, likes: 8,
      article: {...article, content: {blocks: [{text: opening}]}}}});
  });
  const response = await handleRequest(discordRequest("https://pawx.eu.cc/alice/article/456"));
  const {components} = getComponentEmbed(await response.text());
  const text = components.filter(({type}) => type === 10).map(({content}) => content).join("\n");
  assert.equal(components[0].items[0].media.url, image);
  assert.ok(text.includes(opening.slice(0, 1000)));
  assert.ok(text.includes("[Show more](https://x.com/i/article/123)"));
  assert.match(text, /> 740/);
  assert.match(text, /\[8\]\(https:\/\/x.com\/intent\/like\?tweet_id=456\)/);
});

test("missing tweet counts leave the main actions available", () => {
  const tweet = {id_str: "123", text: "A tweet", view_count: 80};
  const compact = compactPost(tweet, {metrics: "essential"}).content;
  const full = postComponentEmbed(tweet, "123", "https://x.com/i/web/status/123");
  for (const [label, path] of [["Reply", "tweet?in_reply_to="], ["Retweet", "retweet?tweet_id="], ["Like", "like?tweet_id="]]) {
    const action = "[" + label + "](https://x.com/intent/" + path + "123)";
    assert.ok(compact.includes(action));
    assert.ok(full.includes(action));
  }
  assert.match(full, /80 Views/);
  assert.doesNotMatch(full, /\/analytics/);
});

test("long post text preserves blank lines and restricted metrics use dimmed icons", () => {
  const tweet = {
    id_str: "123", user: {screen_name: "alice"}, text: "A".repeat(281) + "\n\nSecond paragraph",
    reply_count: 5, retweet_count: 4, favorite_count: 3, bookmark_count: 2, view_count: 100,
    restricted_actions: ["reply", "like", "bookmark"],
  };
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", "https://x.com/alice/status/123"));
  const text = component.components.map(({content}) => content).filter(Boolean).join("\n");
  assert.match(text, /-# A{281}\n\n-# Second paragraph/);
  assert.match(text, /<:rd:\d+> 5/);
  assert.match(text, /<:ld:\d+> 3/);
  assert.match(text, /<:bd:\d+> 2/);
  assert.doesNotMatch(text, /in_reply_to=|intent\/like/);
  assert.match(text, /\[4\]\(https:\/\/x\.com\/intent\/retweet\?tweet_id=123\)/);
});

test("profile embeds group badges, automation, and available spotlight sections", () => {
  const component = JSON.parse(
    profileComponentEmbed(
      {
        user: {
          name: "Alice",
          screen_name: "alice",
          profile_image_url_https: "https://pbs.twimg.com/profile_images/123/avatar_normal.jpg",
          verified: true,
          is_translator: true,
          description: "A profile with https://example.com",
          entities: {
            description: {
              urls: [
                {
                  indices: [15, 34],
                  expanded_url: "https://example.com/",
                  display_url: "example.com",
                },
              ],
            },
          },
          affiliation: { username: "PlaceholderC" },
          highlighted_label: {
            description: "Automated",
            url: "https://x.com/ssoggycat",
          },
          professional: { categories: ["Maid & Butler Service"] },
          created_at: "2022-09-10T00:00:00.000Z",
          friends_count: 4856,
          followers_count: 2658,
          statuses_count: 17714,
        },
        locationSpotlight: {
          url: "https://www.reissue.co.jp/",
          address: "Tokyo, Japan",
          status: "Closed",
          hours: "Opens Thursday at 10:00 AM",
          imageUrl: "https://message.style/cdn/location.png",
        },
        communities: [
          {
            name: "Hello Street Cats",
            description: "Tweets about the feeders",
            members: 15100,
            bannerUrl: "https://pbs.twimg.com/community_banner_img/banner.jpg",
          },
        ],
        tweets: [],
      },
      { username: "alice" },
      null,
    ),
  ).component;
  const title = component.components.find(({accessory}) => accessory?.type === 11 && accessory.description === "@alice's profile picture");
  const header = title.components[0].content;
  const follow = component.components[component.components.indexOf(title) + 1];
  assert.deepEqual(follow.accessory, {type: 2, style: 5, label: "Follow", url: "https://x.com/intent/follow?screen_name=alice"});
  const text = component.components
    .flatMap((child) => child.components ?? [child])
    .filter((child) => child.type === 10)
    .map((child) => child.content)
    .join("\n");

  assert.match(header, /^### Alice <:vr:/);
  assert.match(header, /Affiliated with \[@PlaceholderC\]/);
  assert.match(header, /<:am:1485998146046656562> Automated by \[@ssoggycat\]/);
  assert.doesNotMatch(header.split("\n")[0], /<:pf:/);
  assert.match(text, /A profile with https:\/\/example\.com\//);
  assert.match(text, /<:pf:1486106054994558976> Maid & Butler Service/);
  assert.match(text, /\[Joined September 2022\]\(https:\/\/x\.com\/alice\/about\)/);
  assert.doesNotMatch(text, /<:vm:|\[About\]/);
  assert.match(text, /\[\*\*4,856\*\* Following\]\(https:\/\/x\.com\/alice\/following\)/);
  assert.match(text, /\[\*\*2,658\*\* Followers\]\(https:\/\/x\.com\/alice\/followers\)/);
  assert.match(text, /\*\*Location\*\*/);
  assert.match(text, /Hello Street Cats/);
  assert.ok(
    component.components.some(
      (child) =>
        child.type === 9 &&
        child.accessory?.media?.url === "https://message.style/cdn/location.png",
    ),
  );
  assert.equal(component.components.some((child) => child.type === 1), false);
});

test("profile requests render Discord metadata with a color sampled from the banner", async () => {
  const image = new Image(2, 1);
  image.setPixelAt(0, 0, 0x336699ff);
  image.setPixelAt(1, 0, 0x336699ff);
  const banner = await image.encodePNG();
  const profile = {
    name: "Alice",
    screen_name: "alice",
    description: "A test profile",
    profile_banner_url: "https://pbs.twimg.com/profile_banners/1/banner.png",
    profile_image_url_https: "https://pbs.twimg.com/profile_images/1/avatar_normal.jpg",
    created_at: "2022-09-10T00:00:00.000Z",
    followers_count: 1200,
  };
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        headerProps: { screenName: "alice" },
        timeline: {
          entries: [
            {
              type: "tweet",
              content: { tweet: { id_str: "456", text: "hello", user: profile } },
            },
          ],
        },
      },
    },
  })}</script>`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "syndication.twitter.com") return new Response(html);
    if (url.hostname === "pbs.twimg.com") {
      return new Response(banner, { headers: { "content-type": "image/png" } });
    }
    throw new Error(`unexpected fetch: ${url.href}`);
  };

  try {
    const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/alice?tweets"));
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /property="og:title" content="Alice \(@alice\)"/);
    assert.match(body, /property="og:image" content="https:\/\/pbs\.twimg\.com\/profile_banners\/1\/banner\.png"/);
    assert.match(body, /name="theme-color" content="#336699"/);
    assert.match(body, /\*\*1,200\*\* Followers/);

    const component = getComponentEmbed(body);
    assert.equal(component.type, 17);
    assert.equal(component.accent_color, 0x336699);
    assert.ok(countComponents(component) <= 40);
    assert.ok(component.components.some((child) => child.type === 12));
    assert.ok(component.components.some((child) => child.type === 9));
    assert.ok(component.components.some((child) => child.type === 14));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("desktop profile data includes auxiliary affiliate badges and professional IDs", () => {
  const cache = (result) => "value:" + JSON.stringify(JSON.stringify({
    data: {user_result_by_screen_name: {result}},
  }));
  const profile = {core: {screen_name: "alice"}, rest_id: "123"};
  const html = [
    cache(profile),
    cache({
      ...profile,
      identity_profile_labels_highlighted_label: {label: {
        url: {url: "https://twitter.com/first"},
        auxiliary_user_labels: [{url: {url: "https://twitter.com/second"}}],
      }},
      professional: {id: btoa("Professional:1982851152346787845")},
    }),
  ].join(",");
  const user = profilePageIdentity(html, "Alice");
  assert.deepEqual(user.affiliations, ["first", "second"]);
  assert.equal(user.professional.id_str, "1982851152346787845");
  assert.equal(profilePageIdentity(html, "bob"), null);
});

test("public profile timelines match anonymous relay entries by profile identity", () => {
  const cache = (result) => "value:" + JSON.stringify(JSON.stringify({
    data: {user_result_by_screen_name: {result}},
  }));
  const timeline = (id, text) => ({id, profile_user_originals_timeline: {instructions: [{
    entries: [{content: {itemContent: {tweet_results: {result: {rest_id: "123", legacy: {full_text: text}}}}}}],
  }]}});
  const html = [
    cache({id: "relay-bob", core: {screen_name: "bob"}}),
    cache({id: "relay-alice", core: {screen_name: "alice"}}),
    cache(timeline("relay-bob", "Bob's timeline")),
    cache(timeline("relay-alice", "Alice's timeline")),
  ].join(",");
  assert.deepEqual(profilePageTweets(html, "Alice").map(({text}) => text), ["Alice's timeline"]);
});

test("public profile work experience shows role details and the company image", async (context) => {
  context.mock.timers.enable({apis: ["Date"], now: new Date("2026-12-15T00:00:00Z")});
  const image = "https://pbs.twimg.com/misc_img/123/example?format=png&name=orig&cat=44";
  const relay = (result) => "value:" + JSON.stringify(JSON.stringify({data: {user_result_by_screen_name: {result}}}));
  const identity = {id: "relay-alice", rest_id: "123", core: {screen_name: "alice"}, privacy: {protected: false}};
  const work = {id: identity.id, work_experience: {entries: [
    {title: "Current role", company_name: "Example &amp; Co", employment_type: "FULL_TIME", location: "Remote",
      start_year: 1900, start_month: 1, company_image: {result: {media_info: {original_img_url: image}}}},
    {title: "Previous role", employment_type: "PART_TIME", start_year: 2024, start_month: 3, end_year: 2025, end_month: 6},
  ]}};
  const html = '<meta property="og:title" content="Alice (@alice) on X">' + relay(identity) + relay(work);
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    if (url.hostname === "syndication.twitter.com") return new Response(null, {status: 429});
    assert.equal(url.href, "https://x.com/alice");
    return new Response(html);
  });
  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/alice"));
  const {components} = getComponentEmbed(await response.text());
  const card = components.find(({accessory}) => accessory?.media?.url.includes("/misc_img/"));
  assert.equal(card.accessory.media.url, image.replace("name=orig", "name=240x240"));
  assert.equal(card.components[0].content, "**Current role**\n-# Example & Co · Full\\-time · Remote\n-# Jan 1900 - Present · 126 yrs 11 mos");
  assert.ok(components.some(({content}) => content?.includes("Mar 2024 - Jun 2025 · 1 yr 3 mos")));
});

test("public profile fallbacks show the protected badge without timeline content", async (context) => {
  const relay = (result) => "value:" + JSON.stringify(JSON.stringify({
    data: {user_result_by_screen_name: {result}},
  }));
  const identity = {id: "relay-alice", rest_id: "123", core: {screen_name: "alice"}};
  const profile = relay({...identity, professional: {category: []}});
  const privacy = relay({id: identity.id, privacy: {protected: true}});
  const timeline = relay({id: identity.id, profile_user_originals_timeline: {instructions: [{
    entries: [{content: {itemContent: {tweet_results: {result: {rest_id: "456", legacy: {full_text: "Protected body"}}}}}}],
  }]}});
  const title = '<meta property="og:title" content="Alice (@alice) on X">';
  let html;
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    if (url.hostname === "syndication.twitter.com") return new Response(null, {status: 429});
    assert.equal(url.href, "https://x.com/alice");
    return new Response(html);
  });
  for (const signal of [privacy, '$username#_profile#alice{} l:$R[0]={profileStatus:"ProtectedFromViewer",restId:"123"}']) {
    html = [title, profile, signal, timeline].join("\n");
    const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/alice"));
    const body = await response.text();
    assert.match(JSON.stringify(getComponentEmbed(body)), /<:pv:1486000566361391305>/);
    assert.doesNotMatch(body, /Protected body/);
  }
});

test("root serves the README without intercepting the existing url alias", async () => {
  const asset = new Response("<main>readme</main>");
  const env = {ASSETS: {fetch: () => asset}};
  const base = "https://pawx.eu.cc/";
  assert.equal(await handleRequest(new Request(base), env), asset);
  const response = await handleRequest(new Request(base + "?url=https://x.com/alice"), env);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "https://x.com/alice");
  const tweet = await handleRequest(new Request(base + "alice/status/123"), env);
  assert.equal(tweet.headers.get("location"), "https://x.com/alice/status/123");
  const post = await handleRequest(new Request(base + "?post_id=123"), env);
  assert.equal(post.headers.get("location"), "https://x.com/?post_id=123");
});

test("profile and tweet previews list distinct affiliation handles without a standalone badge name", () => {
  const user = normalizeUser({
    core: {screen_name: "alice", name: "Alice"},
    affiliates_highlighted_label: {labels: [
      {description: "Badge nickname", url: {url: "https://twitter.com/First"}},
      {user_results: {result: {core: {screen_name: "Second"}}}},
    ]},
    identity_profile_labels_highlighted_label: {label: {screen_name: "FIRST"}},
    about_profile: {affiliate_username: "Third"},
  });
  assert.deepEqual(user.affiliations, ["First", "Second", "Third"]);

  const links = "[@First](https://x.com/First), [@Second](https://x.com/Second) and [@Third](https://x.com/Third)";
  const profile = JSON.parse(profileComponentEmbed({user, tweets: []}, {username: "alice"}));
  const header = profile.component.components[0].components[0].content;
  assert.ok(header.includes("(Affiliated with " + links + ")"));
  assert.ok(!header.includes("Badge nickname"));
  const tweet = compactPost({user, id_str: "123", text: "Tweet"});
  assert.ok(tweet.content.includes("(affiliated with " + links + ")"));
});

test("profile requests fall back to FxTwitter when timeline syndication is rate-limited", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "syndication.twitter.com") {
      return new Response("rate limited", { status: 429 });
    }
    if (url.hostname === "x.com") {
      return new Response("profile page unavailable", { status: 403 });
    }
    if (url.hostname === "api.fxtwitter.com") {
      assert.equal(url.pathname, "/2/profile/NASA");
      assert.equal(url.searchParams.get("about_account"), "1");
      return Response.json({
        code: 200,
        user: {
          screen_name: "NASA",
          id: "11348282",
          name: "NASA",
          description: "Making the seemingly impossible, possible.",
          avatar_url: "https://pbs.twimg.com/profile_images/123/avatar_normal.jpg",
          location: "Pale Blue Dot",
          website: { url: "https://nasa.gov/", display_url: "nasa.gov" },
          joined: "Wed Dec 19 20:20:32 +0000 2007",
          protected: false,
          followers: 92000000,
          following: 115,
          statuses: 74000,
          verification: { verified: true, type: "government" },
        },
      });
    }
    throw new Error(`unexpected fetch: ${url.href}`);
  };

  try {
    const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/NASA"));
    const body = await response.text();
    assert.equal(response.status, 200);
    const component = getComponentEmbed(body);
    const text = component.components
      .flatMap((child) => child.components ?? [child])
      .filter((child) => child.type === 10)
      .map((child) => child.content)
      .join("\n");
    assert.match(text, /NASA/);
    assert.match(text, /<:gv:/);
    assert.match(text, /Pale Blue Dot/);
    assert.match(text, /\[\*\*92,000,000\*\* Followers\]\(https:\/\/x\.com\/NASA\/followers\)/);
    assert.match(body, /nasa\.gov/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("profile requests use X page metadata when timeline syndication is rate-limited", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "syndication.twitter.com") {
      return new Response("rate limited", { status: 429 });
    }
    if (url.hostname === "x.com") {
      assert.equal(url.pathname, "/NASA");
      return new Response(
        `<meta property="og:title" content="NASA (@NASA) on X">
         <meta name="twitter:creator" content="@NASA">
         <meta name="twitter:description" content="Science &amp; discovery">
         <meta property="og:image" content="https://pbs.twimg.com/profile_images/123/avatar_400x400.jpg">
         <meta name="twitter:label1" content="Posts">
         <meta name="twitter:data1" content="74.6K">
         <meta name="twitter:label2" content="Date joined">
         <meta name="twitter:data2" content="December 2007">
         $R[0]={i:"#$username#_profile#NASA{}",s:"success",l:$R[1]={affiliateLabelDescription:"Automated",affiliateLabelUrl:"https://x.com/ssoggycat",avatarUrl:"https://pbs.twimg.com/profile_images/123/avatar_normal.jpg",bannerUrl:"https://pbs.twimg.com/profile_banners/123/banner.jpg",createdAtMs:1662121772073,description:"Science & discovery",followers:2658,following:4856,hasHighlights:!1,isBlueVerified:!1,isOwnProfile:!1,location:"Location & spotlight",name:"NASA",profileStatus:"Available",restId:"11348282",screenName:"NASA",tweets:17714,verifiedType:null},ssr:!0}`,
      );
    }
    if (url.hostname === "pbs.twimg.com") {
      return new Response("banner unavailable", { status: 404 });
    }
    throw new Error(`unexpected fetch: ${url.href}`);
  };

  try {
    const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/NASA"));
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /NASA \(@NASA\)/);
    const component = getComponentEmbed(body);
    const text = component.components
      .flatMap((child) => child.components ?? [child])
      .filter((child) => child.type === 10)
      .map((child) => child.content)
      .join("\n");
    assert.match(text, /<:am:1485998146046656562>/);
    assert.match(text, /Automated by \[@ssoggycat\]/);
    assert.match(text, /Science & discovery/);
    assert.match(text, /Location & spotlight/);
    assert.match(text, /\[Joined September 2022\]\(https:\/\/x\.com\/NASA\/about\)/);
    assert.match(text, /\[\*\*4,856\*\* Following\]\(https:\/\/x\.com\/NASA\/following\)/);
    assert.match(text, /\[\*\*2,658\*\* Followers\]\(https:\/\/x\.com\/NASA\/followers\)/);
    assert.doesNotMatch(text, /\*\*17,714\*\* Tweets/);
    assert.match(body, /\*\*17,714\*\* Tweets/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("syndication replies keep visible mentions and show their parent chain", async (context) => {
  const mentions = ["parent", "alice", "bob", "carol", "visible"];
  const prefix = mentions.slice(0, -1).map((handle) => "@" + handle).join(" ") + " ";
  const body = prefix + "@visible thanks for the link";
  const tweet = (id, screen_name, text) => ({
    __typename: "Tweet", id_str: id, text,
    favorite_count: 1, conversation_count: 1,
    user: {screen_name, profile_banner_url: "https://pbs.twimg.com/profile_banners/example"},
  });
  const root = tweet("10", "root", "The original tweet");
  const parent = {...tweet("20", "parent", "The direct parent tweet"), in_reply_to_status_id_str: "10",
    in_reply_to_screen_name: "root", photos: [{url: "https://pbs.twimg.com/media/parent.jpg"}]};
  const focal = {
    ...tweet("30", "focal", body), in_reply_to_screen_name: "parent", in_reply_to_status_id_str: "20",
    display_text_range: [prefix.length, body.length],
    entities: {user_mentions: mentions.map((screen_name) => {
      const start = body.indexOf("@" + screen_name);
      return {screen_name, indices: [start, start + screen_name.length + 1]};
    })},
    parent: {...tweet("20", "parent", "The inline parent preview"), retweet_count: 14},
  };
  const posts = new Map([["10", root], ["20", parent], ["30", focal]]);
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    if (url.hostname === "cdn.syndication.twimg.com") return Response.json(posts.get(url.searchParams.get("id")));
    assert.equal(url.hostname, "api.fxtwitter.com");
    const id = url.pathname.split("/").at(-1);
    return Response.json({tweet: {id, views: 80, retweets: 99, bookmarks: 0}});
  });
  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/focal/status/30"));
  const {components} = getComponentEmbed(await response.text());
  assert.match(components[0].content, /The original tweet/);
  assert.doesNotMatch(components[0].content, /Replying to/);
  assert.match(components[1].components[0].content, /The direct parent tweet/);
  assert.match(components[1].components[0].content, /\[1\]\(https:\/\/x\.com\/intent\/tweet\?in_reply_to=20\)/);
  assert.match(components[1].components[0].content, /\[14\]\(https:\/\/x\.com\/intent\/retweet\?tweet_id=20\)/);
  assert.match(components[1].components[0].content, /<:bk:\d+> 0/);
  assert.equal(components[1].accessory.media.url, "https://pbs.twimg.com/media/parent.jpg");
  assert.match(components[2].content, /-# \[@focal\]\(https:\/\/x.com\/focal\)\n-# Replying to \[@parent\]\(https:\/\/x.com\/parent\), \[@alice\]\(https:\/\/x.com\/alice\) and 2 others\n\[@visible\]\(https:\/\/x.com\/visible\) thanks for the link/);
});

test("post requests supplement missing syndication counts without replacing values", async () => {
  const post = {
    __typename: "Tweet",
    id_str: "123",
    text: "A public post",
    favorite_count: 5,
    view_count: 80,
    bookmark_count: 2,
    created_at: "2026-12-10T14:58:00.000Z",
    user: { name: "Alice", screen_name: "alice" },
  };
  const user = {
    name: "Alice",
    screen_name: "alice",
    description: "Profile details",
    profile_image_url_https: "https://pbs.twimg.com/profile_images/123/avatar_normal.jpg",
  };
  const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
    props: {
      pageProps: {
        headerProps: { screenName: "alice" },
        timeline: {
          entries: [{ type: "tweet", content: { tweet: { id_str: "123", user } } }],
        },
      },
    },
  })}</script>`;
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.hostname === "cdn.syndication.twimg.com") {
      assert.equal(url.searchParams.get("id"), "123");
      return Response.json(post);
    }
    if (url.hostname === "syndication.twitter.com") return new Response(html);
    if (url.hostname === "api.fxtwitter.com" && url.pathname === "/status/123") {
      return Response.json({tweet: {
        id: "123", replies: 0, retweets: 13, likes: 999, views: 999, bookmarks: 999, quotes: 1,
      }});
    }
    throw new Error(`unexpected fetch: ${url.href}`);
  };

  try {
    const response = await handleRequest(
      discordRequest("https://x.com.coolsite.cv/alice/status/123?v"),
    );
    const body = await response.text();
    assert.equal(response.status, 200);
    assert.match(body, /A public post/);
    assert.match(body, /lk:1486030091124342885&gt; \[5\]/);
    assert.match(body, /vm:1486115728720400544&gt; \[View tweet\]/);
    assert.match(body, /View tweet/);

    const component = getComponentEmbed(body);
    assert.equal(component.type, 17);
    assert.ok(countComponents(component) <= 40);
    assert.ok(component.components.some((child) => child.type === 9));
    const text = JSON.stringify(component);
    assert.match(text, /\[[^\]]*Dec 10, 2026\]\(https:\/\/x\.com\/i\/status\/123\)/);
    assert.match(text, / · 80 Views/);
    assert.doesNotMatch(body, /\/analytics/);
    assert.match(text, /<:bk:1580600648775500017> 2/);
    assert.match(text, /\[0\]\(https:\/\/x\.com\/intent\/tweet\?in_reply_to=123\)/);
    assert.match(text, /\[13\]\(https:\/\/x\.com\/intent\/retweet\?tweet_id=123\)/);
    const details = component.components.find(({content}) => content?.includes("80 Views"));
    assert.match(details.content, /\]\(https:\/\/x\.com\/i\/status\/123\) · \[1 Quote Tweet\]\(https:\/\/x\.com\/i\/status\/123\/quotes\) · \[13 Retweets\]\(https:\/\/x\.com\/i\/status\/123\/retweets\) · 80 Views$/);
    assert.equal(component.components.filter(({type}) => type === 14).length, 1);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("large twitter videos select a smaller rendition or show a poster with a watch link", () => {
  const poster = "https://pbs.twimg.com/amplify_video_thumb/example.jpg";
  const variants = [256000, 2176000].map((bitrate) => ({
    bitrate, content_type: "video/mp4", url: `https://video.twimg.com/amplify_video/${bitrate}.mp4`,
  }));
  const render = (duration_millis) => JSON.parse(postComponentEmbed({
    id_str: "123", user: {screen_name: "alice"}, text: "Video",
    mediaDetails: [{type: "video", media_url_https: poster, video_info: {duration_millis, variants}}],
    video: {variants: [{type: "video/mp4", src: variants[1].url}]},
  }, "123", "https://x.com/i/status/123")).component.components;
  const medium = render(410000).find(({type}) => type === 12);
  assert.deepEqual(medium.items.map(({media}) => media.url), [variants[0].url]);
  assert.equal(render(600000).find(({type}) => type === 12).items[0].media.url, variants[0].url);
  const long = render(600001);
  assert.equal(long.find(({type}) => type === 12).items[0].media.url, poster);
  assert.ok(long.some(({content}) => content?.includes(`you can still watch it [here](${variants[1].url})`)));
  const oversized = render(10075923);
  assert.equal(oversized.find(({type}) => type === 12).items[0].media.url, poster);
  assert.ok(oversized.some(({content}) => content?.includes(`you can still watch it [here](${variants[1].url})`)));
  const summary = JSON.parse(postComponentEmbed({
    id_str: "123", user: {screen_name: "alice"}, text: "Video",
    video: {durationMs: 600001, poster, variants},
  }, "123", "https://x.com/i/status/123")).component.components;
  assert.equal(summary.find(({type}) => type === 12).items[0].media.url, poster);
  assert.ok(summary.some(({content}) => content?.includes(`you can still watch it [here](${variants[1].url})`)));
});

test("twitter GIFs use the configured converter and keep the native source when disabled", () => {
  const url = "https://video.twimg.com/tweet_video/sample.gif.mp4";
  const clip = "https://video.twimg.com/tweet_video/Example_1.mp4";
  const origin = "https://media.example.com";
  const render = (media, video, converter = origin) => JSON.parse(postComponentEmbed({
    id_str: "123", user: {screen_name: "alice"}, text: "Example", mediaDetails: media, video,
  }, "123", "https://x.com/i/status/123", null, {}, false, converter)).component.components.find(({type}) => type === 12)
    .items.map((item) => item.media.url);
  const variant = {content_type: "video/mp4", url: clip};
  assert.deepEqual(render([{type: "animated_gif", video_info: {variants: [variant]}}], {variants: [variant]}),
    [origin + "/gif/v2/Example_1.gif"]);
  assert.deepEqual(render([], {contentType: "gif", variants: [{type: "video/mp4", src: clip}]}),
    [origin + "/gif/v2/Example_1.gif"]);
  assert.deepEqual(render([], {contentType: "gif", variants: [variant]}, null), [clip]);
  assert.deepEqual(render([{type: "video", video_info: {variants: [variant]}}]), [clip]);
  assert.deepEqual(render([{type: "animated_gif", video_info: {variants: [{...variant, url}]}}]), [url]);
  const native = {content_type: "image/gif", url: "https://pbs.twimg.com/media/Example_1.gif"};
  assert.deepEqual(render([{type: "animated_gif", video_info: {variants: [variant, native]}}]), [native.url]);
});

test("the GIF route serves the converter response and falls back when conversion fails", async (context) => {
  const request = new Request("https://pawx.eu.cc/gif/v2/Example_1.gif?unused=1", {
    headers: {range: "bytes=0-5"},
  });
  const env = {GIF_CONVERTER_ORIGIN: "https://converter.example.com"};
  const mock = context.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(url, "https://converter.example.com/gif/Example_1.gif");
    assert.equal(options.redirect, "manual");
    assert.equal(options.headers.get("range"), "bytes=0-5");
    return new Response("GIF89a", {
      status: 206, headers: {"content-type": "image/gif", "content-range": "bytes 0-5/123"},
    });
  });
  const converted = await handleRequest(request, env);
  assert.equal(converted.status, 206);
  assert.equal(converted.headers.get("content-range"), "bytes 0-5/123");
  assert.equal(converted.headers.get("content-type"), "image/gif");
  assert.equal(await converted.text(), "GIF89a");
  mock.mock.mockImplementation(async () => new Response(null, {status: 503}));
  for (const config of [env, {}]) {
    const fallback = await handleRequest(request, config);
    assert.equal(fallback.status, 302);
    assert.equal(fallback.headers.get("location"), "https://video.twimg.com/tweet_video/Example_1.mp4");
  }
});

test("dmca media uses twitter's placeholder instead of the original attachment", () => {
  const image = "https://pbs.twimg.com/media/removed.jpg";
  const video = "https://video.twimg.com/removed.mp4";
  const tweet = normalizeTweet({
    rest_id: "123",
    legacy: {full_text: "Post", extended_entities: {media: [
      {type: "photo", media_url_https: image, ext_media_availability: {reason: "Dmcaed"}},
      {type: "video", media_url_https: image + "?video", ext_media_availability: {reason: "Dmcaed"},
        video_info: {variants: [{content_type: "video/mp4", url: video}]}},
    ]}},
  });
  const payload = postComponentEmbed(tweet, "123", "https://x.com/i/web/status/123");
  assert.match(payload, /static\/dmca\/dmca-med\.jpg/);
  assert.match(payload, /static\/dmca\/video-preview-img\.png/);
  assert.doesNotMatch(payload, /removed\.(?:jpg|mp4)/);
  assert.match(payload, /This media is unavailable/);
});

test("deleted tweet media retains its attachment followed by archive links for the tweet", () => {
  const url = "https://pbs.twimg.com/media/deleted.jpg";
  const tweet = normalizeTweet({
    rest_id: "123",
    core: {user_results: {result: {rest_id: "1", core: {screen_name: "alice", name: "Alice"}}}},
    legacy: {full_text: "Tweet", extended_entities: {media: [
      {type: "photo", media_url_https: url, ext_media_availability: {status: "Unavailable", reason: "Deleted"}},
    ]}},
  });
  const page = "https://x.com/alice/status/123";
  const {component} = JSON.parse(postComponentEmbed(tweet, "123", page));
  const gallery = component.components.findIndex(({type}) => type === 12);
  assert.equal(component.components[gallery].items[0].media.url, url);
  assert.equal(component.components[gallery + 1].content,
    "-# This media is unavailable. You could try checking: " +
    "[Wayback Machine](https://web.archive.org/web/*/" + page + ") | " +
    "[Archive.is](https://archive.is/" + page + ") | " +
    "[Ghost Archive](https://ghostarchive.org/search?term=" + encodeURIComponent(page) + ")");
});

test("commentary and fan account labels stay distinct in post previews", () => {
  for (const label of ["Commentary", "Fan", "Parody"]) {
    const user = normalizeUser({screen_name: "alice", parody_commentary_fan_label: label});
    assert.equal(user.parody, label === "Parody");
    const post = compactPost({id_str: "123", text: "Post", user}, {thumbnail: false});
    assert.ok(post.content.includes(label + " account"));
    assert.equal(post.content.includes("<:pr:"), label === "Parody");
  }
});

test("removed bio routes get a local notice", async () => {
  for (const path of ["/alice/bio", "/i/user/123/bio"]) {
    const response = await handleRequest(discordRequest("https://x.com.coolsite.cv" + path));
    const component = getComponentEmbed(await response.text());
    assert.equal(component.components[0].content, "**Removed**\n-# Extended bios were unfortunately removed server-side :(");
  }
});

test("profile timeline tabs request only the selected feed and omit parent tweets from replies", async (context) => {
  const user = {rest_id: "123", core: {name: "Alice", screen_name: "alice"}};
  const item = (id, body, account = user, parent = undefined) => ({
    rest_id: id,
    core: {user_results: {result: account}},
    legacy: {full_text: body, in_reply_to_status_id_str: parent},
  });
  const calls = [];
  const timelines = {
    UserTweets: [item("222", "profile timeline tweet")],
    UserRepliesTimeline: [item("111", "other user parent", {core: {screen_name: "bob"}}),
      item("223", "profile timeline reply", user, "111")],
    UserPhotoTimeline: ["232", "230", "228", "226", "224"].map((id) => {
      const tweet = item(id, "profile photo tweet");
      tweet.legacy.extended_entities = {media: [{type: "photo", media_url_https: `https://pbs.twimg.com/media/${id}.jpg`}]};
      tweet.legacy.possibly_sensitive = id === "232";
      return tweet;
    }),
    UserVideoTimeline: ["233", "231", "229", "227", "225"].map((id) => {
      const tweet = item(id, "profile video tweet");
      tweet.legacy.extended_entities = {media: [{
        type: "video", media_url_https: `https://pbs.twimg.com/media/${id}.jpg`,
        video_info: {duration_millis: 60000, variants: [
          {content_type: "video/mp4", bitrate: 5000000, url: `https://video.twimg.com/ext_tw_video/large-${id}.mp4`},
          {content_type: "video/mp4", bitrate: 832000, url: `https://video.twimg.com/ext_tw_video/${id}.mp4`},
        ]},
      }]};
      return tweet;
    }),
  };
  context.mock.method(globalThis, "fetch", async (input) => {
    const operation = new URL(input).pathname.split("/").at(-1);
    if (operation === "UserByScreenName") return Response.json({data: {user: {result: user}}});
    if (!timelines[operation]) return Response.json({data: {}});
    calls.push(operation);
    const entries = timelines[operation].map((result) => ({content: {itemContent: {tweet_results: {result}}}}));
    return Response.json({data: {timeline: {instructions: [{entries}]}}});
  });
  const env = {X_AUTH_4: "tabs-test", X_CT0_4: "tabs-test"};
  const base = "https://x.com.coolsite.cv/alice";
  const read = async (suffix) => JSON.stringify(getComponentEmbed(await (await handleRequest(discordRequest(base + suffix), env)).text()));
  assert.match(await read(""), /profile timeline tweet/);
  assert.deepEqual(calls, ["UserTweets"]);
  assert.match(await read("/tweets"), /profile timeline tweet/);
  const replies = await read("/with_replies");
  assert.match(replies, /profile timeline reply/);
  assert.doesNotMatch(replies, /other user parent|profile timeline tweet/);
  const media = await read("/media");
  assert.doesNotMatch(media, /profile (photo|video) tweet/);
  const galleries = JSON.parse(media).components.filter(({type}) => type === 12);
  assert.equal(galleries.length, 1);
  assert.deepEqual(galleries[0].items.map(({media, spoiler}) => [new URL(media.url).pathname.split("/").at(-1), Boolean(spoiler)]), [
    ["233.mp4", false], ["232.jpg", true], ["231.mp4", false], ["230.jpg", false], ["229.mp4", false],
    ["228.jpg", false],
  ]);
  assert.deepEqual(calls, ["UserTweets", "UserTweets", "UserRepliesTimeline", "UserPhotoTimeline", "UserVideoTimeline"]);
});

test("a denied profile replies timeline falls back to public replies without sending twitter credentials", async (context) => {
  const user = {rest_id: "123", core: {name: "Alice", screen_name: "alice"}};
  const xmlitem = (id, creator, title) => [
    "<item><title>" + title + "</title>",
    "<link>https://ruf.st/" + creator + "/status/" + id + "#m</link>",
    "<dc:creator>@" + creator + "</dc:creator>",
    '<guid isPermaLink="false">' + id + '</guid>',
    "<pubDate>Sat, 12 Dec 2026 01:02:03 GMT</pubDate></item>",
  ].join("");
  let fallbacks = 0;
  context.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.hostname === "ruf.st") {
      assert.equal(url.pathname, "/alice/with_replies/rss");
      assert.equal(options.redirect, "manual");
      assert.equal(new Headers(options.headers).has("cookie"), false);
      assert.equal(new Headers(options.headers).has("authorization"), false);
      fallbacks += 1;
      return new Response("<rss><channel>" + [
        xmlitem("223", "alice", "R to @bob: reply &amp; details"),
        xmlitem("222", "alice", "standalone tweet"),
        xmlitem("221", "bob", "R to @alice: another account's reply"),
      ].join("") + "</channel></rss>");
    }
    const operation = url.pathname.split("/").at(-1);
    if (operation === "UserByScreenName") return Response.json({data: {user: {result: user}}});
    if (operation === "UserRepliesTimeline") return Response.json({errors: [{code: 64}]}, {status: 403});
    return Response.json({data: {}});
  });
  const env = {X_AUTH_4: "rss-test", X_CT0_4: "rss-test"};
  const response = await handleRequest(discordRequest("https://pawx.eu.cc/alice/with_replies"), env);
  const {components} = getComponentEmbed(await response.text());
  const text = components.flatMap((component) => component.components ?? [component])
    .map(({content}) => content ?? "").join("\n");
  assert.equal(fallbacks, 1);
  assert.match(text, /reply & details/);
  assert.match(text, /Replying to \[@bob\]/);
  assert.match(text, /https:\/\/x\.com\/i\/status\/223/);
  assert.match(text, /like\?tweet_id=223/);
  assert.doesNotMatch(text, /standalone tweet|another account/);
});

test("lists and communities include tweets on their base route and feed tab", async () => {
  const item = {rest_id: "123", legacy: {full_text: "Timeline example"}};
  const timeline = {instructions: [{entries: [{content: {itemContent: {tweet_results: {result: item}}}}]}]};
  for (const [type, operation, data, feed] of [
    ["list", "ListByIdQuery", {list_by_rest_id_v2: {name: "Example list"}}, "ListTimeline"],
    ["community", "CommunityByRestId", {community_results_by_rest_id: {result: {name: "Example community"}}}, "communityTimelineQuery"],
  ]) {
    const calls = [];
    const readQuery = (name) => {
      calls.push(name);
      return name === operation ? data : timeline;
    };
    const request = {type, id: "789"};
    const summary = await specializedPreview(request, {readQuery});
    assert.deepEqual(calls, [operation, feed]);
    assert.match(JSON.stringify(summary.optional), /Timeline example/);
    if (type === "community") {
      assert.deepEqual(summary.required[1].accessory, {type: 2, style: 5, label: "Join", url: "https://x.com/i/communities/789/join"});
      assert.equal(summary.required[1].components[0].content, "## Example community");
    }
    calls.length = 0;
    const tweets = await specializedPreview({...request, tab: "tweets"}, {readQuery});
    assert.deepEqual(calls, [operation, feed]);
    assert.match(JSON.stringify(tweets.optional), /Timeline example/);
  }
});

test("chat invites put a link button beside the invite heading", async () => {
  const originalUrl = "https://x.com/i/chat/group_join/g12345/example";
  const {required} = await specializedPreview({type: "chat-invite", originalUrl}, {
    pageMetadata: () => ({groupName: "Weekend chat"}),
  });
  assert.deepEqual(required[0].accessory, {type: 2, style: 5, label: "Join Chat", url: originalUrl});
  assert.match(required[0].components[0].content, /^## .*Weekend chat/);
});

test("about previews show matching username history and self-published contact details", async () => {
  const target = {type: "about-user", username: "alice", originalUrl: "https://x.com/alice/about"};
  const user = {
    rest_id: "123",
    core: {name: "Alice", screen_name: "alice"},
    professional: {rest_id: "1982851152346787845"},
  };
  const spotlights = {user_result_by_screen_name: {result: {profilemodules: {v1: [
    {profile_module: {__typename: "AboutModule", data: {contact_info: {email: "hello@example.com", phone: "+1 67 6767 6767"}}}},
  ]}}}};
  const result = await specializedPreview(target, {
    readQuery: (name) => name === "ProfileSpotlightsQuery" ? spotlights : {user: {result: user}},
    readHistory: () => ({accounts: [
      {id_str: "456", screen_names: {unrelated: ["2019-01-01"]}},
      {id_str: "123", screen_names: {alice: ["2021-02-03", "2025-02-03"], old_alice: ["2020-01-02", "2020-01-02"]}},
    ]}),
  });
  assert.match(result.optional[0].content, /Username history\n-# old_alice: 2020-01-02\n-# alice: 2021-02-03 - 2025-02-03$/);
  assert.match(result.optional[1].content, /Contact info\n-# hello@example.com\n-# \+1 67 6767 6767$/);
  assert.equal(result.footer[0].content, "<:id:1581708274858721461> ID: 123\n-# Professional ID: 1982851152346787845");

  const fallback = await specializedPreview(target, {
    readQuery: () => ({user: {result: user}}),
    readContact: () => ({found: true, email: "historic@example.com"}),
  });
  assert.match(fallback.optional.filter(Boolean)[0].content, /historic@example\.com/);
  const absent = await specializedPreview(target, {
    readQuery: () => ({user: {result: user}}),
    readContact: () => ({found: false, email: "historic@example.com"}),
  });
  assert.deepEqual(absent.optional.filter(Boolean), []);

  const empty = await specializedPreview(target, {
    readQuery: () => ({user: {result: {...user, professional: null}}}),
  });
  assert.deepEqual(empty.optional.filter(Boolean), []);
  assert.equal(empty.footer[0].content, "<:id:1581708274858721461> ID: 123");
});

test("about requests can use public profile details when the about query is unavailable", async (context) => {
  context.mock.method(globalThis, "fetch", async (input) => {
    assert.equal(String(input), "https://x.com/froh");
    return new Response([
      '<meta property="og:title" content="Froh Matos (@Froh) / X">',
      '<meta name="twitter:label2" content="Date joined">',
      '<meta name="twitter:data2" content="April 2009">',
    ].join("\n"));
  });
  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/froh/about"));
  const component = getComponentEmbed(await response.text());
  assert.match(component.components[0].content, /About @Froh\n<:jd:\d+> Date joined\n-# April 2009$/);
});

test("unavailable resources get archive links and unknown missing pages get search", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response("", {status: 404}));
  for (const [path, resource] of [
    ["/missingaccount", "account"],
    ["/missingaccount/status/123", "tweet"],
    ["/i/lists/123", "list"],
    ["/i/communities/123", "community"],
    ["/i/article/123", "article"],
  ]) {
    const response = await handleRequest(discordRequest("https://x.com.coolsite.cv" + path + "?test"));
    assert.equal(response.status, 200);
    const {components} = getComponentEmbed(await response.text());
    assert.equal(components.length, 1);
    assert.ok(components[0].content.startsWith("-# This " + resource + " is unavailable."));
    assert.ok(components[0].content.includes("https://archive.is/https://x.com" + path + ")"));
  }

  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/settings/missing"));
  const {components} = getComponentEmbed(await response.text());
  assert.match(components[0].content, /^-# Hmm[.]{3}this page doesn.t exist/);
  assert.equal(components[1].components[0].label, "Search");
});

test("generic X metadata gets the temporary failure preview", async (context) => {
  context.mock.method(globalThis, "fetch", async () => new Response([
    '<meta property="og:title" content="X">',
    '<meta name="description" content="The everything app">',
  ].join("\n")));
  const response = await handleRequest(discordRequest("https://x.com.coolsite.cv/settings/notifications?test"));
  const component = getComponentEmbed(await response.text());
  assert.deepEqual(component.components, [{
    type: 10,
    content: "**Oops!**\n-# Couldn't load this embed. This might be a temporary issue so try appending a url parameter like ``?test`` to refresh it.",
  }]);
});

test("tweet text uses the full available budget before any translation is included", () => {
  const tweet = {id_str: "123", user: {screen_name: "alice"}, text: "Original wording ".repeat(200)};
  const url = "https://x.com/alice/status/123";
  const untranslated = postComponentEmbed(tweet, "123", url);
  const translated = postComponentEmbed({
    ...tweet, translation: {text: "Translated wording ".repeat(40), language: "Spanish"},
  }, "123", url);
  assert.equal(JSON.parse(translated).component.components[0].content, JSON.parse(untranslated).component.components[0].content);
  assert.doesNotMatch(translated, /Translated wording/);
  assert.match(translated, /https:\/\/x\.com\/i\/status\/123/);

  const requested = postComponentEmbed({
    ...tweet, translation_only: true, translation: {text: "Translated wording ".repeat(200), language: "Spanish"},
  }, "123", url);
  assert.doesNotMatch(requested, /Original wording/);
  assert.ok((requested.match(/Translated wording/g) ?? []).length > 40);
});

test("language selectors reuse matching Grok text, fetch another language, and skip the source language", async (context) => {
  const user = {rest_id: "3", core: {screen_name: "alice", name: "Alice"}};
  const focal = {
    rest_id: "123",
    core: {user_results: {result: user}},
    legacy: {
      full_text: "おはよう", lang: "ja", reply_count: 2, retweet_count: 3,
      favorite_count: 4, bookmark_count: 5, quote_count: 0,
    },
    views: {count: "20"},
    grok_translated_post_with_availability: {data: {text: "Buenos días", destination_language: "es"}},
  };
  const calls = [];
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    const operation = url.pathname.split("/").at(-1);
    if (operation === "TweetResultByRestId") return Response.json({data: {tweetResult: {result: focal}}});
    if (operation === "UserByScreenName") return Response.json({data: {user: {result: user}}});
    if (operation === "translateTweet") {
      calls.push(url.pathname.match(/destinationLanguage=Some\(([^)]+)\)/)?.[1]);
      return Response.json({
        translationState: "Success", translation: "Good morning",
        destinationLanguage: "en", translationSource: "Google",
      });
    }
    throw new Error("unexpected upstream query " + operation);
  });
  const env = {X_AUTH_4: "translation-test", X_CT0_4: "translation-test"};
  const base = "https://pawx.eu.cc/alice/status/123";
  const read = async (suffix) => {
    const response = await handleRequest(discordRequest(base + suffix), env);
    return getComponentEmbed(await response.text()).components.map(({content}) => content ?? "").join("\n");
  };
  assert.match(await read("/Spanish"), /<:gr:\d+> Translated to Spanish\n-# Buenos días/);
  const english = await read("?en");
  assert.match(english, /<:g1:\d+> Translated to English\n-# Good morning/);
  assert.doesNotMatch(english, /Buenos días|おはよう/);
  const plain = await read("");
  assert.match(plain, /おはよう/);
  assert.match(plain, /Buenos días/);
  assert.doesNotMatch(await read("/ja"), /Translated|Good morning|Buenos días/);
  assert.deepEqual(calls, ["en"]);
});

test("tweet detail keeps the ancestor chain and displays five direct replies only by request", async (context) => {
  const calls = [];
  const user = {rest_id: "3", core: {screen_name: "alice", name: "Alice"}};
  const tweet = (id, text, parent) => ({
    rest_id: id,
    core: {user_results: {result: user}},
    legacy: {
      full_text: text,
      created_at: "2026-12-10T14:58:00.000Z",
      in_reply_to_status_id_str: parent,
      bookmark_count: 2,
    },
    views: {count: "11"},
  });
  const root = tweet("10", "ancestor body");
  const focal = tweet("20", "focal body", "10");
  focal.quoted_status_result = {result: tweet("300", "quote body", "20")};
  const replies = Array.from({length: 6}, (_, index) =>
    tweet(String(21 + index), "direct reply " + (index + 1), "20"));
  const entry = (item) => ({content: {itemContent: {tweet_results: {result: item}}}});
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    const op = url.pathname.split("/").pop();
    if (op === "TweetResultByRestId") return Response.json({data: {tweetResult: {result: focal}}});
    if (op === "UserByScreenName") return Response.json({data: {user: {result: user}}});
    if (op !== "TweetDetail") throw new Error("unexpected upstream query " + op);
    calls.push(JSON.parse(url.searchParams.get("variables")).rankingMode);
    return Response.json({data: {timeline: {instructions: [{
      type: "TimelineAddEntries",
      entries: [root, focal, tweet("40", "nested reply", "21"), ...replies].map(entry),
    }]}}});
  });
  const env = {X_AUTH_4: "test", X_CT0_4: "test"};
  const base = "https://x.com.coolsite.cv/alice/status/20";
  const plain = JSON.stringify(getComponentEmbed(await (await handleRequest(discordRequest(base), env)).text()));
  const ranked = JSON.stringify(getComponentEmbed(
    await (await handleRequest(discordRequest(base + "?sort_replies=recent"), env)).text(),
  ));
  assert.match(plain, /ancestor body/);
  assert.doesNotMatch(plain, /direct reply|nested reply/);
  assert.match(ranked, /direct reply 5/);
  assert.doesNotMatch(ranked, /direct reply 6|nested reply/);
  assert.equal(ranked.match(/quote body/g)?.length, 1);
  assert.deepEqual(calls, ["Relevance", "Recency"]);
});
