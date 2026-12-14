<p align="center">
<img src="assets/logo.svg" width="200">
<h1 align="center"><a href="https://github.com/sogful/twitter-embed">twitter embeds enhanced</a></h1>
</p>

a cloudflare worker that provides overly formatted (component v2) twitter embeds for discord. i made it a bit too cluttered though <img src="assets/lol.webp" width="18" align="center">

### instances
- https://x.com.coolsite.cv
- https://x.twitter.cat
- https://pawx.eu.cc

## supported
- tweets<br>
  <sup>
  /``user``/status/``id``, /``user``/statuses/``id``, /i/status/``id``, /i/web/status/``id``, /home?post_id=``id`` <br>
  \+ /photo/``num``, /video/``num`` on a status <br>
  for up to five replies: /replies, /comments, ?replies, ?comments, or ?sort_replies=recency, likes, relevant or relevancy <br>
  for translations: append language code or name like /en, ?en, /spanish or ?spanish <br>
  for other lists: /retweets, /reposts, /likes
  </sup>
- articles<br>
  <sup>/i/article/``id`` or a tweet linking to an article</sup>
- accounts<br>
  <sup>
  /``user``, /@``user``, /i/user/``id`` <br>
  \+ /about, /bio, /following, /followers, /verified_followers <br>
  \+ /tweets, /posts, ?tweets, ?posts for recent tweets, /with_replies or /replies for replies, /media for media tweets
  </sup>
- lists<br>
  <sup>/i/lists/``id``, /``user``/lists/``slug`` <br>
  \+ /members, /subscribers, /followers <br>
  \+ /tweets, /posts, ?tweets, ?posts for recent tweets</sup>
- communities<br>
  <sup>/i/communities/``id`` <br>
  \+ /about, /members, /moderators, /join <br>
  \+ /tweets, /posts, ?tweets, ?posts for recent tweets</sup>
- gc invites<br>
  <sup>/i/chat/group_join/g``id``/``token``, /i/xchat_group_join/g``id``/``token``</sup>
- other web intents<br>
  <sup>/intent/tweet *or* /share, /intent/tweet?in_reply_to=``id``, /intent/retweet?tweet_id=``id``, /intent/like?tweet_id=``id``, /intent/user *or* /intent/follow (screen_name/user_id)</sup>

profile, list and community links show their details and tweet previews when space allows. tweets show the original text first and include a translation when it fits. a language suffix shows the translation on its own. <br>
append /nitter, ?nitter, /guest, /anon or /anonymous to use nitter for the redirect and twitter links

### setting up scraping

it's relatively easy, add an object with auth_token and ct0 for each twitter session you add in ``.env``'s X_SESSIONS, make sure to separate entries with commas. preferably use suspended or throwaway accounts. this is morally correct as it's twitter <br>
<sup>set the value as the worker secret X_SESSIONS for prod</sup>
<br>

for username history on /about, in ``.env`` set MEMORY_LOL_TOKEN to your [memory.lol](https://memory.lol/) google_token cookie <br>

for GIF conversion on Cloudflare, deploy `npx wrangler deploy --config wrangler.gif.toml` and set `GIF_CONVERTER_ORIGIN` in the embed worker to the converter's public HTTPS origin. the converter caches GIFs. the embed worker falls back to twitter's MP4 if the clip exceeds conversion limits or Cloudflare stops the conversion.

to run the converter on your own host, use `python scripts/gif.py` with FFmpeg installed and serve it behind an HTTPS reverse proxy. leave `GIF_CONVERTER_ORIGIN` empty to use twitter's original MP4.
<sup>and the same as a worker secret in prod</sup>
<br>
to deploy:

```
powershell
npm install
npm run dev
npm test
npm run check
```

### credits
documentation from the one and only [emusks](https://emusks.tiago.zip/)! <br>
nitter links are powered by [ruf.st](https://ruf.st) <br>
username history is powered by [memory.lol](https://memory.lol)



