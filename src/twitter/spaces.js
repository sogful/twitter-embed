import {formatDate, spaceIdFromUrl} from "../preview/format.js";

export function spaceIdFromTweet(tweet) {
  for (const item of tweet.entities?.urls ?? []) {
    const id = spaceIdFromUrl(item.unwound_url ?? item.expanded_url ?? item.url);
    if (id) return id;
  }
  return spaceIdFromUrl(tweet.card_details?.destination);
}

function spacetime(value) {
  if (value == null || value === "") return NaN;
  return /^\d+$/.test(String(value)) ? Number(value) : Date.parse(value);
}

export function spaceSummary(space) {
  const start = spacetime(space.started_at ?? space.start ?? space.scheduled_start);
  const seconds = Math.floor((spacetime(space.ended_at) - start) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor(seconds / 60) % 60;
  const tail = String(seconds % 60).padStart(2, "0");
  const duration = seconds >= 0
    ? (hours ? hours + ":" + String(minutes).padStart(2, "0") : String(minutes)) + ":" + tail
    : "";
  const count = space.total_live_listeners ?? space.participant_count;
  const listeners = count != null && Number.isSafeInteger(Number(count))
    ? new Intl.NumberFormat("en").format(count) + " tuned in" : "";
  const date = formatDate(start, {month: "short", day: "numeric"});
  return {duration, details: [listeners, date, duration].filter(Boolean).join(" · ")};
}
