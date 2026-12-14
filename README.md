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
  <sup>append /photo, /video, or /media to show just attachments. append /1, /2, etc. to select an item in tweet order.</sup><br>
  \+ /photo/``num``, /video/``num`` on a status <br>
  for up to five replies: /replies, /comments, ?replies, ?comments, or ?sort_replies=recency, likes, relevant or relevancy <br>
  for translations: append language code or name like /en, ?en, /spanish or ?spanish <br>
  for other lists: /retweets, /reposts, /likes
  </sup>
- articles<br>
  <sup>/i/article/``id`` or a tweet linking to an article</sup>
- spaces<br>
  <sup>/i/spaces/``id``</sup>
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

profile, list and community links show their details and tweet previews when discord's embed size limit allows.<br>
append /nitter or ?nitter to make all links accessible without login!

### setting up scraping

it's relatively easy, add an object with auth_token and ct0 for each twitter session you add in ``.env``'s X_SESSIONS, make sure to separate entries with commas. preferably use suspended or throwaway accounts. this is morally correct as it's twitter <br>
<sup>set the value as the worker secret X_SESSIONS for prod</sup>
<br><br>
for username history in /about, in ``.env`` set MEMORY_LOL_TOKEN to your [memory.lol](https://memory.lol/) google_token cookie <br>
<br>
for gif conversion, deploy `npx wrangler deploy --config wrangler.gif.toml` and set `GIF_CONVERTER_ORIGIN` in the embed worker to the converter's public https origin.<br>
if the converter fails for one reason or another it'll fallback to twitter's crappy mp4s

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



