import assert from "node:assert/strict";
import test from "node:test";
import {postComponentEmbed} from "../src/preview/embeds.js";
import {applyPostSupplement, supplementPost} from "../src/twitter/postfallback.js";

const tweet = {
  id_str: "123",
  note_tweet: {id: "note"},
  text: "The first part of the tweet",
  user: {screen_name: "alice"},
};

const url = "https://x.com/i/status/123";
const encode = (value) => new TextEncoder().encode(value);
const parts = (post) => JSON.parse(postComponentEmbed(post, "123", url)).component.components;
const headline = (post) => parts(post)[0].content;

test("the full note from the public tweet page replaces a syndication excerpt", async () => {
  const text = "The first part of the tweet and the entire rest of the text.";
  const relative = {rest_id: "999", note_tweet: {note_tweet_results: {result: {text: "Incorrect post body"}}}};
  const record = {rest_id: "123", note_tweet: {note_tweet_results: {result: {text}}}};
  const relay = (result) => "value:" + JSON.stringify(JSON.stringify({data: {tweet_result_by_rest_id: {result}}}));
  const data = await supplementPost(tweet, async (source) => source.includes("api.fxtwitter.com")
    ? encode(JSON.stringify({tweet: {id: "123", is_note_tweet: true, text: "A different external rendering with extra text.", views: 740}}))
    : encode(relay(relative) + "," + relay(record)), 4096);
  assert.equal(data.text, text);
  assert.equal(data.view_count, 740);
  assert.equal(data.text_incomplete, false);
  const rendered = headline({...tweet, ...data});
  assert.ok(rendered.includes(text));
  assert.ok(!rendered.includes("Show more"));
});

test("a supplement in flight preserves full text and counts returned by the conversation", () => {
  const current = {text: "Full conversation text", text_incomplete: false, reply_count: 2, views: {count: "740"}};
  applyPostSupplement(current, {
    text: "Other text", text_incomplete: false, reply_count: 1, view_count: 100, retweet_count: 3,
  });
  assert.deepEqual(current, {text: "Full conversation text", text_incomplete: false, reply_count: 2,
    views: {count: "740"}, retweet_count: 3});
});

test("an external note can fill the gap, and an unresolved excerpt always links to show more", async () => {
  const preview = { ...tweet, text: tweet.text + "…" };
  assert.match(headline(preview), /tweet… \[Show more\]\(https:\/\/x\.com\/i\/status\/123\)/);
  const data = await supplementPost(preview, async (source) => {
    if (!source.includes("api.fxtwitter.com")) throw new Error("unavailable");
    return encode(JSON.stringify({tweet: {
      id: "123", is_note_tweet: true, text: "The first part of the tweet with additional paragraphs.",
    }}));
  }, 4096);
  assert.ok(headline({...preview, ...data}).includes("additional paragraphs."));
  assert.ok(!headline({...preview, ...data}).includes("Show more"));
});
