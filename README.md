# twitter embeds enhanced
a cloudflare worker that provides overly formatted component v2 embeds for discord. MAYBE it's too overboard, but i personally like it

## supported
- tweets<br>
  <sup>
  /``user``/status/``id``, /``user``/statuses/``id``, /i/status/``id``, /i/web/status/``id``, /home?post_id=``id``, /photo/<n> *or* /video/<n> on a status <br>
  for replies: /replies, ?sort_replies=recency, likes, relevancy. <br>
  for other lists: /retweets, /reposts, /likes
  </sup>
- accounts<br>
  <sup>
  /``user``, /@``user``, /i/user/``id``, and ``user`` tabs /about, /following, /followers, /verified_followers.
  </sup>
- lists<br>
  <sup>/i/lists/``id`` *or* /``user``/lists/<slug><br>
  /members, /subscribers, *or* /followers.</sup>
- communities<br>
  <sup>/i/communities/``id``<br>
  /about, /members, /moderators, *or* /join.</sup>
- gc invites<br>
  <sup>/i/chat/group_join/g``id``/<token> *or* /i/xchat_group_join/g``id``/<token>.</sup>
- web intents<br>
  <sup>/intent/tweet *or* /share, /intent/tweet?in_reply_to=``id``, /intent/retweet?tweet_id=``id``, /intent/like?tweet_id=``id``, /intent/user *or* /intent/follow (screen_name/user_id)</sup>

## scraping

to have more complete data that isn't from the guest session, the worker will rotate accounts. probably use suspended ones<br>
add an object with auth_token & ct0 for each twitter session you add in ``.env``'s X_SESSIONS, make sure to separate entries with commas<br>
the worker will rotate through the configured pairs. set the same array value as the Worker secret X_SESSIONS for production.

powered by the one and only emusks

## deploy

```
powershell
npm install
npm run dev
npm test
npm run check
```

