import assert from "node:assert/strict";
import test from "node:test";
import {
  dominantColorFromImage,
  escapeHtml,
  postDescription,
  postImage,
} from "../src/format.js";
import { profileDescription, profileImage, profileTitle } from "../src/profile.js";
import { unfurlPreviewLinks } from "../src/unfurl.js";

test("post descriptions format available stats and skip missing fields", () => {
  const description = postDescription({
    id_str: "123",
    created_at: "2026-07-25T21:40:00.000Z",
    text: "hello",
    favorite_count: 1500,
    reply_count: 0,
    user: { name: "Example", screen_name: "example" },
  });

  assert.match(description, /hello/);
  assert.match(
    description,
    /\[Jul 25, 2026[^\]]+\]\(https:\/\/x\.com\/example\/status\/123\)/,
  );
  assert.match(description, /1\.5K/);
  assert.match(description, /<:replies:/);
  assert.match(
    description,
    /<:likescolored:1486031769353326663> \[1\.5K\]\(https:\/\/x\.com\/intent\/like\?tweet_id=123\)/,
  );
  assert.match(
    description,
    /<:viewmore:1486115728720400544> \[View tweet\]\(https:\/\/x\.com\/example\/status\/123\)/,
  );
  assert.doesNotMatch(description, /\[<:[^>]+>/);
  assert.doesNotMatch(description, /undefined|null/);
  assert.doesNotMatch(description, /<:views:/);
});

test("post text uses link entities when extended entities only contain media", () => {
  const description = postDescription({
    text: "Visit example.com",
    entities: {
      urls: [
        {
          indices: [6, 17],
          expanded_url: "https://example.com/",
          display_url: "example.com",
        },
      ],
    },
    extended_entities: { media: [] },
  });

  assert.match(description, /Visit https:\/\/example\.com\/$/);
});

test("tweet and bio links use entity destinations and bounded t.co redirects", async (context) => {
  const requests = [];
  context.mock.method(globalThis, "fetch", async (input, options) => {
    requests.push(String(input));
    assert.equal(options.redirect, "manual");
    assert.equal(options.method, "HEAD");
    return new Response(null, {status: 301, headers: {Location: "https://example.com/resolved"}});
  });
  const tweet = {
    text: "  👋  https://t.co/entity https://t.co/media https://t.co/fallback #twitter $RBLX",
    entities: {urls: [{
      url: "https://t.co/entity",
      expanded_url: "https://example.com/full",
      display_url: "t.co/entity",
    }]},
    extended_entities: {media: [{url: "https://t.co/media", type: "photo"}]},
  };
  const user = {description: "Bio https://t.co/fallback"};
  await unfurlPreviewLinks(tweet, user);

  const description = postDescription(tweet);
  assert.match(description, /https:\/\/example\.com\/full/);
  assert.equal(description.match(/https:\/\/example\.com\/resolved/g)?.length, 1);
  assert.match(description, /\[#twitter\]\(https:\/\/x\.com\/search\?q=%23twitter\)/);
  assert.match(description, /\[\$RBLX\]\(https:\/\/x\.com\/search\?q=%24RBLX\)/);
  assert.doesNotMatch(description, /t\.co/);
  assert.match(profileDescription(user), /https:\/\/example\.com\/resolved/);
  assert.equal(requests.filter((item) => item.endsWith("/fallback")).length, 1);
  assert.equal(requests.some((item) => item.endsWith("/entity")), false);
});

test("profile descriptions omit absent details and keep available profile data", () => {
  const description = profileDescription(
    {
      name: "Example",
      screen_name: "example",
      is_blue_verified: true,
      description: "A public profile",
      followers_count: 1200,
      created_at: "2022-09-10T00:00:00.000Z",
    },
    [],
  );

  assert.match(description, /<:verified:/);
  assert.match(description, /A public profile/);
  assert.match(description, /\*\*1,200\*\* Followers/);
  assert.match(description, /\[Joined September 2022\]\(https:\/\/x\.com\/example\/about\)/);
  assert.doesNotMatch(description, /Location|undefined|null/);
});

test("profile titles and images safely handle missing and present fields", () => {
  assert.equal(profileTitle(null, null, "123"), "twitter user 123");
  assert.equal(profileImage({ profile_image_url_https: "https://pbs.twimg.com/profile_images/123/avatar_normal.jpg" }),
    "https://pbs.twimg.com/profile_images/123/avatar_400x400.jpg");
  assert.equal(profileImage({ profile_image_url_https: "https://example.com/avatar.png" }), null);
});

test("tweet images only accept X media URLs", () => {
  assert.equal(
    postImage({ photos: [{ url: "https://pbs.twimg.com/media/photo.jpg" }] }),
    "https://pbs.twimg.com/media/photo.jpg",
  );
  assert.equal(postImage({ photos: [{ url: "https://example.com/photo.jpg" }] }), null);
});

test("banner dominant color chooses the most common quantized color", () => {
  const colors = [0xee3311ff, 0xe93110ff, 0xe93110ff, 0x2244ccff];
  const image = {
    width: colors.length,
    height: 1,
    getPixelAt(x) {
      return colors[x];
    },
  };
  assert.equal(dominantColorFromImage(image), "#eb3210");
});

test("HTML metadata values are escaped", () => {
  assert.equal(escapeHtml(`<script a="b">&'`), "&lt;script a=&quot;b&quot;&gt;&amp;&#39;");
});
