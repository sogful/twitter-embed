import languages from "../../assets/languages.json" with {type: "json"};
import {twitterJson} from "./graphql.js";

const names = new Intl.DisplayNames("en", {type: "language", fallback: "none"});

function languageName(value) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

export function translationLanguage(selector) {
  if (typeof selector !== "string" || selector.length > 60) return null;
  const name = languageName(selector);
  if (Object.hasOwn(languages, name)) return languages[name];
  if (/^[a-z]{2,3}(?: [a-z]{4})?(?: (?:[a-z]{2}|\d{3}))?$/.test(name)) {
    const [code] = Intl.getCanonicalLocales(name.replaceAll(" ", "-"));
    if (code && names.of(code.split("-")[0]) && !/^(?:und|mul|zxx|mis)(?:-|$)/i.test(code)) return code;
  }
  return null;
}

export function translationName(code) {
  return names.of(code) ?? code;
}

/*//////////////////////////////////////////////////////////////////////*/

export async function applyPostTranslation(tweet, id, language, sessions) {
  if (!language) return;
  if (language === translationLanguage(tweet.lang)) {
    tweet.translation = null;
    return;
  }
  tweet.translation_only = true;
  if (language !== translationLanguage(tweet.translation?.code ?? tweet.translation?.language)) {
    tweet.translation = await fetchTranslation(sessions, tweet.id_str ?? id, language);
  }
  if (!tweet.translation) tweet.translation_unavailable = translationName(language);
}

export async function defaultPostTranslation(tweet, id, sessions, payload) {
  const source = translationLanguage(tweet.lang);
  if (tweet.translation || !source || /^en(?:-|$)/i.test(source) ||
    !payload || new TextEncoder().encode(payload).byteLength > 2800) return null;
  return fetchTranslation(sessions, tweet.id_str ?? id, "en");
}

export async function fetchTranslation(sessions, tweetid, language) {
  const code = translationLanguage(language);
  if (!sessions?.length || !/^\d{1,30}$/.test(tweetid ?? "") || !code) return null;

  const url = new URL("https://api.x.com/1.1/strato/column/None/" +
    `tweetId=${tweetid},destinationLanguage=Some(${code}),translationSource=Some(X),` +
    "feature=None,timeout=None,onlyCached=None/translation/service/translateTweet");
  let result;
  try {
    result = await twitterJson(sessions, url, {name: "translation", language: code});
  } catch {
    return null;
  }

  if (result.translationState !== "Success" || typeof result.translation !== "string" || !result.translation.trim()) return null;
  const destination = translationLanguage(result.destinationLanguage);
  if (!destination || destination.split("-")[0] !== code.split("-")[0]) return null;
  return {
    text: result.translation,
    code: destination,
    language: translationName(destination),
    entities: result.entities,
    provider: typeof result.translationSource === "string" ? result.translationSource.toLowerCase() : undefined,
  };
}
