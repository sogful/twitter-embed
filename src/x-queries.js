// Query ids and feature flags from emusks 2.3.25 (https://emusks.tiago.zip).
// The package itself is not imported: it depends on cycletls, which cannot run in Workers.
export const X_QUERIES = {
  "ArticleByEntityIdQuery": {
    "id": "Iy-TSU1r5fJgj7cu_0j_EQ"
  },
  "UserByScreenName": {
    "id": "AMIBMjtxEEATh4z8V9GtRg",
    "features": {
      "hidden_profile_subscriptions_enabled": true,
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "subscriptions_verification_info_is_identity_verified_enabled": true,
      "subscriptions_verification_info_verified_since_enabled": true,
      "highlights_tweets_tab_ui_enabled": true,
      "responsive_web_twitter_article_notes_tab_enabled": true,
      "subscriptions_feature_can_gift_premium": true,
      "creator_subscriptions_tweet_preview_api_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true
    }
  },
  "UserTweets": {
    "id": "P4MigfQQcQgVgHNg1_H5lA",
    "features": {
      "rweb_video_screen_enabled": true,
      "rweb_cashtags_enabled": true,
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "creator_subscriptions_tweet_preview_api_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true,
      "premium_content_api_read_enabled": true,
      "communities_web_enable_tweet_community_results_fetch": true,
      "c9s_tweet_anatomy_moderator_badge_enabled": true,
      "responsive_web_grok_analyze_button_fetch_trends_enabled": true,
      "responsive_web_grok_analyze_post_followups_enabled": true,
      "rweb_cashtags_composer_attachment_enabled": true,
      "responsive_web_jetfuel_frame": true,
      "rweb_sports_post_context_enabled": true,
      "responsive_web_grok_share_attachment_enabled": true,
      "responsive_web_grok_annotations_enabled": true,
      "articles_preview_enabled": true,
      "responsive_web_edit_tweet_api_enabled": true,
      "rweb_conversational_replies_downvote_enabled": true,
      "graphql_is_translatable_rweb_tweet_is_translatable_enabled": true,
      "view_counts_everywhere_api_enabled": true,
      "longform_notetweets_consumption_enabled": true,
      "responsive_web_twitter_article_tweet_consumption_enabled": true,
      "content_disclosure_indicator_enabled": true,
      "content_disclosure_ai_generated_indicator_enabled": true,
      "responsive_web_grok_show_grok_translated_post": true,
      "responsive_web_grok_analysis_button_from_backend": true,
      "post_ctas_fetch_enabled": true,
      "freedom_of_speech_not_reach_fetch_enabled": true,
      "standardized_nudges_misinfo": true,
      "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": true,
      "longform_notetweets_rich_text_read_enabled": true,
      "longform_notetweets_inline_media_enabled": true,
      "responsive_web_nested_quote_preview_enabled": true,
      "responsive_web_grok_image_annotation_enabled": true,
      "responsive_web_grok_imagine_annotation_enabled": true,
      "responsive_web_grok_community_note_auto_translation_is_enabled": true,
      "responsive_web_enhance_cards_enabled": true
    }
  },
  "TweetResultByRestId": {
    "id": "CxpIrb-Lt2oBpojNjvDatg",
    "features": {
      "creator_subscriptions_tweet_preview_api_enabled": true,
      "premium_content_api_read_enabled": true,
      "communities_web_enable_tweet_community_results_fetch": true,
      "c9s_tweet_anatomy_moderator_badge_enabled": true,
      "responsive_web_grok_analyze_button_fetch_trends_enabled": true,
      "responsive_web_grok_analyze_post_followups_enabled": true,
      "rweb_cashtags_composer_attachment_enabled": true,
      "responsive_web_jetfuel_frame": true,
      "rweb_sports_post_context_enabled": true,
      "responsive_web_grok_share_attachment_enabled": true,
      "responsive_web_grok_annotations_enabled": true,
      "articles_preview_enabled": true,
      "responsive_web_edit_tweet_api_enabled": true,
      "rweb_conversational_replies_downvote_enabled": true,
      "graphql_is_translatable_rweb_tweet_is_translatable_enabled": true,
      "view_counts_everywhere_api_enabled": true,
      "longform_notetweets_consumption_enabled": true,
      "responsive_web_twitter_article_tweet_consumption_enabled": true,
      "content_disclosure_indicator_enabled": true,
      "content_disclosure_ai_generated_indicator_enabled": true,
      "responsive_web_grok_show_grok_translated_post": true,
      "responsive_web_grok_analysis_button_from_backend": true,
      "post_ctas_fetch_enabled": true,
      "rweb_cashtags_enabled": true,
      "freedom_of_speech_not_reach_fetch_enabled": true,
      "standardized_nudges_misinfo": true,
      "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": true,
      "longform_notetweets_rich_text_read_enabled": true,
      "longform_notetweets_inline_media_enabled": true,
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "responsive_web_nested_quote_preview_enabled": true,
      "responsive_web_grok_image_annotation_enabled": true,
      "responsive_web_grok_imagine_annotation_enabled": true,
      "responsive_web_grok_community_note_auto_translation_is_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true
    }
  },
  "UsersByRestIds": {
    "id": "ubfbnAM4qTlMTOYleYhXSg",
    "features": {
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true
    }
  },
  "TweetDetail": {
    "id": "z-3ZLa-NQ8Sp09diHkJNBg",
    "features": {
      "rweb_video_screen_enabled": true,
      "rweb_cashtags_enabled": true,
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "creator_subscriptions_tweet_preview_api_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true,
      "premium_content_api_read_enabled": true,
      "communities_web_enable_tweet_community_results_fetch": true,
      "c9s_tweet_anatomy_moderator_badge_enabled": true,
      "responsive_web_grok_analyze_button_fetch_trends_enabled": true,
      "responsive_web_grok_analyze_post_followups_enabled": true,
      "rweb_cashtags_composer_attachment_enabled": true,
      "responsive_web_jetfuel_frame": true,
      "rweb_sports_post_context_enabled": true,
      "responsive_web_grok_share_attachment_enabled": true,
      "responsive_web_grok_annotations_enabled": true,
      "articles_preview_enabled": true,
      "responsive_web_edit_tweet_api_enabled": true,
      "rweb_conversational_replies_downvote_enabled": true,
      "graphql_is_translatable_rweb_tweet_is_translatable_enabled": true,
      "view_counts_everywhere_api_enabled": true,
      "longform_notetweets_consumption_enabled": true,
      "responsive_web_twitter_article_tweet_consumption_enabled": true,
      "content_disclosure_indicator_enabled": true,
      "content_disclosure_ai_generated_indicator_enabled": true,
      "responsive_web_grok_show_grok_translated_post": true,
      "responsive_web_grok_analysis_button_from_backend": true,
      "post_ctas_fetch_enabled": true,
      "freedom_of_speech_not_reach_fetch_enabled": true,
      "standardized_nudges_misinfo": true,
      "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": true,
      "longform_notetweets_rich_text_read_enabled": true,
      "longform_notetweets_inline_media_enabled": true,
      "responsive_web_nested_quote_preview_enabled": true,
      "responsive_web_grok_image_annotation_enabled": true,
      "responsive_web_grok_imagine_annotation_enabled": true,
      "responsive_web_grok_community_note_auto_translation_is_enabled": true,
      "responsive_web_enhance_cards_enabled": true
    }
  },
  "AboutAccountQuery": {
    "id": "TzOG2twZEfhr9KmClvVVqA",
    "features": {}
  },
  "ProfileSpotlightsQuery": {
    "id": "mzoqrVGwk-YTSGME1dRfXQ",
    "features": {}
  },
  "CommunityByRestId": {
    "id": "rIxAH4KDVwQqKkUa4oos3g",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider"
    ]
  },
  "CommunityRulesQuery": {
    "id": "bGecRUHRnNHrl_GX7ikXZw",
    "providers": []
  },
  "communityTimelineQuery": {
    "id": "XYvM3hHo5xWNQ2tpclYrbg",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "communityMembersQuery": {
    "id": "L2g68RhKFtA9zo19NfCfzA",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "communityModeratorsQuery": {
    "id": "gxlEruGzQ08BpzLn7j9Rwg",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "smartTagHoverCardQuery": {
    "id": "foX3C6-uluC-QSwC7WsYBQ",
    "providers": []
  },
  "ListByIdQuery": {
    "id": "gmadeLiDak80WI7IJFqR9g",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider"
    ]
  },
  "ListTimeline": {
    "id": "cpjTdtdq3ddzH_NSlpztWQ",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "listMembersQuery": {
    "id": "ZNJTKe2Z8SQH97Q8ghNYgw",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "listSubscribersQuery": {
    "id": "nGLlctNhstRc9vUkcUWRxQ",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "listSlugRedirectQuery": {
    "id": "xcS52Umx3FxiBZs4Rz2fww",
    "providers": []
  },
  "followersQuery": {
    "id": "DahSK9_b42XWFU-K0GyWMQ",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "followingQuery": {
    "id": "xhUMmd1Hh-7F-xoYeeFS-w",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "verifiedFollowersQuery": {
    "id": "ZKe18ltrkvYP41jpKfwSIA",
    "providers": [
      "xclientsfeaturesappviewerisloggedinrelayprovider",
      "xclientsfeaturestranslationgroktranslatedpostenabledrelayprovider",
      "replydownvoteenabledrelayprovider",
      "postctafetchenabledrelayprovider",
      "xclientsfeaturestweetcomponentsgrokanalyzepostrelayprovider",
      "xclientsfeaturestranslationnoteautotranslationenabledrelayprovider",
      "liveeventpostcontextenabledrelayprovider",
      "xclientsfeaturestweetsportspostcontextenabledrelayprovider",
      "timelineuserbioautotranslationrelayprovider"
    ]
  },
  "Retweeters": {
    "id": "ejbN-ncMTOLXFAmhKJjsEg",
    "features": {
      "rweb_video_screen_enabled": true,
      "rweb_cashtags_enabled": true,
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "creator_subscriptions_tweet_preview_api_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true,
      "premium_content_api_read_enabled": true,
      "communities_web_enable_tweet_community_results_fetch": true,
      "c9s_tweet_anatomy_moderator_badge_enabled": true,
      "responsive_web_grok_analyze_button_fetch_trends_enabled": true,
      "responsive_web_grok_analyze_post_followups_enabled": true,
      "rweb_cashtags_composer_attachment_enabled": true,
      "responsive_web_jetfuel_frame": true,
      "rweb_sports_post_context_enabled": true,
      "responsive_web_grok_share_attachment_enabled": true,
      "responsive_web_grok_annotations_enabled": true,
      "articles_preview_enabled": true,
      "responsive_web_edit_tweet_api_enabled": true,
      "rweb_conversational_replies_downvote_enabled": true,
      "graphql_is_translatable_rweb_tweet_is_translatable_enabled": true,
      "view_counts_everywhere_api_enabled": true,
      "longform_notetweets_consumption_enabled": true,
      "responsive_web_twitter_article_tweet_consumption_enabled": true,
      "content_disclosure_indicator_enabled": true,
      "content_disclosure_ai_generated_indicator_enabled": true,
      "responsive_web_grok_show_grok_translated_post": true,
      "responsive_web_grok_analysis_button_from_backend": true,
      "post_ctas_fetch_enabled": true,
      "freedom_of_speech_not_reach_fetch_enabled": true,
      "standardized_nudges_misinfo": true,
      "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": true,
      "longform_notetweets_rich_text_read_enabled": true,
      "longform_notetweets_inline_media_enabled": true,
      "responsive_web_nested_quote_preview_enabled": true,
      "responsive_web_grok_image_annotation_enabled": true,
      "responsive_web_grok_imagine_annotation_enabled": true,
      "responsive_web_grok_community_note_auto_translation_is_enabled": true,
      "responsive_web_enhance_cards_enabled": true
    }
  },
  "Favoriters": {
    "id": "0nWJCraaleFE7YTp4m7ZVw",
    "features": {
      "rweb_video_screen_enabled": true,
      "rweb_cashtags_enabled": true,
      "profile_label_improvements_pcf_label_in_post_enabled": true,
      "responsive_web_profile_redirect_enabled": true,
      "rweb_tipjar_consumption_enabled": true,
      "verified_phone_label_enabled": true,
      "creator_subscriptions_tweet_preview_api_enabled": true,
      "responsive_web_graphql_timeline_navigation_enabled": true,
      "premium_content_api_read_enabled": true,
      "communities_web_enable_tweet_community_results_fetch": true,
      "c9s_tweet_anatomy_moderator_badge_enabled": true,
      "responsive_web_grok_analyze_button_fetch_trends_enabled": true,
      "responsive_web_grok_analyze_post_followups_enabled": true,
      "rweb_cashtags_composer_attachment_enabled": true,
      "responsive_web_jetfuel_frame": true,
      "rweb_sports_post_context_enabled": true,
      "responsive_web_grok_share_attachment_enabled": true,
      "responsive_web_grok_annotations_enabled": true,
      "articles_preview_enabled": true,
      "responsive_web_edit_tweet_api_enabled": true,
      "rweb_conversational_replies_downvote_enabled": true,
      "graphql_is_translatable_rweb_tweet_is_translatable_enabled": true,
      "view_counts_everywhere_api_enabled": true,
      "longform_notetweets_consumption_enabled": true,
      "responsive_web_twitter_article_tweet_consumption_enabled": true,
      "content_disclosure_indicator_enabled": true,
      "content_disclosure_ai_generated_indicator_enabled": true,
      "responsive_web_grok_show_grok_translated_post": true,
      "responsive_web_grok_analysis_button_from_backend": true,
      "post_ctas_fetch_enabled": true,
      "freedom_of_speech_not_reach_fetch_enabled": true,
      "standardized_nudges_misinfo": true,
      "tweet_with_visibility_results_prefer_gql_limited_actions_policy_enabled": true,
      "longform_notetweets_rich_text_read_enabled": true,
      "longform_notetweets_inline_media_enabled": true,
      "responsive_web_nested_quote_preview_enabled": true,
      "responsive_web_grok_image_annotation_enabled": true,
      "responsive_web_grok_imagine_annotation_enabled": true,
      "responsive_web_grok_community_note_auto_translation_is_enabled": true,
      "responsive_web_enhance_cards_enabled": true
    }
  }
};
