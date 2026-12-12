<p align="center">
<img src=".github/logo.svg" width="200">
<h1>twitter embeds enhanced</h1>
</p>

a cloudflare worker that provides overly formatted (component v2) embeds for discord. MAYBE it's too overboard, but i personally like it <img src=".github/lol.webp" width="18" align="center">

## supported
- tweets<br>
  <sup>
  /``user``/status/``id``, /``user``/statuses/``id``, /i/status/``id``, /i/web/status/``id``, /home?post_id=``id`` <br>
  \+ /photo/``num``, /video/``num`` on a status <br>
  for replies: /replies, ?sort_replies=recency, likes, relevancy. <br>
  for other lists: /retweets, /reposts, /likes
  </sup>
- articles<br>
  <sup>/i/article/``id`` or a tweet linking to an article</sup>
- accounts<br>
  <sup>
  /``user``, /@``user``, /i/user/``id`` <br>
  \+ /about, /following, /followers, /verified_followers.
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

## scraping

to have more complete data that isn't from the guest session, the worker rotates accounts! probably use suspended ones<br>
add an object with auth_token and ct0 for each twitter session you add in ``.env``'s X_SESSIONS, make sure to separate entries with commas<br>
set the same array value as the worker secret X_SESSIONS for prod

powered by the one and only [emusks](https://emusks.tiago.zip/)

## deploy

```
powershell
npm install
npm run dev
npm test
npm run check
```

