<p align="center">
<img src="assets/logo.svg" width="200">
<h1 align="center">twitter embeds enhanced</h1>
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
  for replies: /replies, ?sort_replies=recency, likes, relevancy <br>
  for other lists: /retweets, /reposts, /likes
  </sup>
- articles<br>
  <sup>/i/article/``id`` or a tweet linking to an article</sup>
- accounts<br>
  <sup>
  /``user``, /@``user``, /i/user/``id`` <br>
  \+ /about, /bio, /following, /followers, /verified_followers
  </sup>
- lists<br>
  <sup>/i/lists/``id``, /``user``/lists/``slug`` <br>
  \+ /members, /subscribers, /followers</sup>
- communities<br>
  <sup>/i/communities/``id`` <br>
  \+ /about, /members, /moderators, /join</sup>
- gc invites<br>
  <sup>/i/chat/group_join/g``id``/``token``, /i/xchat_group_join/g``id``/``token``</sup>
- other web intents<br>
  <sup>/intent/tweet *or* /share, /intent/tweet?in_reply_to=``id``, /intent/retweet?tweet_id=``id``, /intent/like?tweet_id=``id``, /intent/user *or* /intent/follow (screen_name/user_id)</sup>

1-5 tweet previews will appear for profiles, lists, communities etc, depending on what the character limit allows! <br>
appending /nitter, ?nitter will change the redirect and all linked text to use nitter.

### setting up scraping

it's relatively easy, add an object with auth_token and ct0 for each twitter session you add in ``.env``'s X_SESSIONS, make sure to separate entries with commas. preferably use suspended or throwaway accounts. this is morally correct as it's twitter <br>
<sup>set the value as the worker secret X_SESSIONS for prod</sup>
<br>

for username history on /about, in ``.env`` set MEMORY_LOL_TOKEN to your [memory.lol](https://memory.lol/) google_token cookie <br>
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



