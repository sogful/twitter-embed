import assert from "node:assert/strict";
import test from "node:test";
import {timelineMediaGallery} from "../src/embeds.js";
import {specializedPreview} from "../src/pages.js";
import {resolveTarget} from "../src/routes.js";
import {profileTimeline} from "../src/timelines.js";

const alice = {rest_id: "1", core: {name: "Alice", screen_name: "alice"}};

function timeline(ids, cursor) {
  const entries = ids.map((id) => ({content: {itemContent: {tweet_results: {result: {
    rest_id: String(id),
    core: {user_results: {result: alice}},
    legacy: {extended_entities: {media: [
      {type: "photo", media_url_https: "https://pbs.twimg.com/media/" + id + ".jpg"},
    ]}},
  }}}}}));
  if (cursor) entries.push({content: {cursorType: "Bottom", value: cursor}});
  return {instructions: [{entries}]};
}

function galleryIds(gallery) {
  return gallery.items.map(({media}) => new URL(media.url).pathname.split("/").at(-1).split(".")[0]);
}

test("profile media follows a newer short feed before taking older items", async (context) => {
  const calls = [];
  context.mock.method(globalThis, "fetch", async (input) => {
    const url = new URL(input);
    const operation = url.pathname.split("/").at(-1);
    const {cursor} = JSON.parse(url.searchParams.get("variables"));
    calls.push([operation, cursor]);
    const page = operation === "UserPhotoTimeline"
      ? cursor ? timeline([127, 126, 125, 124, 123, 122]) : timeline([130, 129, 128], "next-photos")
      : timeline([117, 116, 115, 114, 113, 112, 111, 110, 109], "next-videos");
    return Response.json({data: {timeline: page}});
  });

  const sessions = [{label: "media-test", authToken: "test", ct0: "test"}];
  const tweets = await profileTimeline({screen_name: "alice", id_str: "1"}, "media", sessions);
  assert.deepEqual(calls, [
    ["UserPhotoTimeline", undefined], ["UserVideoTimeline", undefined], ["UserPhotoTimeline", "next-photos"],
  ]);
  assert.deepEqual(galleryIds(timelineMediaGallery(tweets)), ["130", "129", "128", "127", "126", "125", "124", "123", "122"]);
});

test("community media uses its dedicated timeline and fills nine gallery items across pages", async () => {
  const target = resolveTarget(new URL("https://pawx.eu.cc/i/communities/123/media"));
  assert.deepEqual(target, {type: "community", id: "123", tab: "media"});
  const calls = [];
  const result = await specializedPreview(target, {
    readQuery: async (operation, variables) => {
      calls.push([operation, variables]);
      if (operation === "CommunityByRestId") return {community_results_by_rest_id: {result: {
        name: "Example Gallery",
        banner_url: "https://pbs.twimg.com/media/banner.jpg",
      }}};
      return variables.cursor
        ? timeline([116, 115, 114], "more-community-media")
        : timeline([122, 121, 120, 119, 118, 117], "next-community-media");
    },
  });
  assert.deepEqual(calls, [
    ["CommunityByRestId", {communityId: "123"}],
    ["communityTimelineMediaQuery", {communityId: "123", count: 20}],
    ["communityTimelineMediaQuery", {communityId: "123", count: 20, cursor: "next-community-media"}],
  ]);
  assert.equal(result.image, "https://pbs.twimg.com/media/banner.jpg");
  assert.equal(result.required.filter(({type}) => type === 12).length, 1);
  assert.deepEqual(galleryIds(result.required.find(({type}) => type === 12)), ["122", "121", "120", "119", "118", "117", "116", "115", "114"]);
});
