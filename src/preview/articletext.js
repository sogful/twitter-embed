import {decodeEntities, limitNewlines, linkedText, literalMarkdown} from "./format.js";
import {safeLink} from "../media/postmedia.js";

const prefixes = {
  "header-one": "### ",
  "header-two": "### ",
  "header-three": "### ",
  blockquote: "> ",
  "unordered-list-item": "- ",
  "ordered-list-item": "1. ",
};
const markers = {BOLD: "**", ITALIC: "*", UNDERLINE: "__", STRIKETHROUGH: "~~"};

function styledtext(text, ranges, start) {
  const end = start + text.length;
  const cuts = [...new Set([start, end, ...ranges.flatMap(({offset, length}) => [offset, offset + length])])]
    .filter((offset) => offset >= start && offset <= end).sort((a, b) => a - b);
  return cuts.slice(1).map((right, index) => {
    const left = cuts[index];
    const styles = new Set(ranges.filter(({offset, length}) => offset <= left && offset + length >= right)
      .map(({style}) => style));
    const active = Object.keys(markers).filter((style) => styles.has(style)).map((style) => markers[style]);
    const value = literalMarkdown(decodeEntities(text.slice(left - start, right - start)));
    if (!active.length) return value;
    const open = active.join("");
    const close = active.reverse().join("");
    return value.replace(/[^\r\n]+/g, (line) => line.replace(/^(\s*)(\S(?:.*\S)?)(\s*)$/,
      (_, before, body, after) => before + open + body + close + after));
  }).join("");
}

function articleblock(block, text, entities) {
  const ranges = block.inlineStyleRanges ?? block.inline_style_ranges ?? [];
  const links = (block.entityRanges ?? block.entity_ranges ?? []).flatMap(({offset, length, key}) => {
    const item = Array.isArray(entities) ? entities.find((entry, index) => String(entry.key ?? index) === String(key)) : entities?.[key];
    const entity = item?.value ?? item;
    const url = entity?.type?.toUpperCase() === "LINK" && safeLink(entity.data?.url ?? entity.data?.href);
    return url && Number.isInteger(offset) && offset >= 0 && length > 0 && offset + length <= text.length
      ? [{offset, end: offset + length, url}] : [];
  }).sort((left, right) => left.offset - right.offset);
  let position = 0;
  let result = "";
  for (const {offset, end, url} of links) {
    if (offset < position) continue;
    result += styledtext(text.slice(position, offset), ranges, position);
    result += linkedText(decodeEntities(text.slice(offset, end)), url);
    position = end;
  }
  result += styledtext(text.slice(position), ranges, position);
  const prefix = prefixes[block.type];
  return prefix ? result.split("\n").map((line) => line ? prefix + line : line).join("\n") : result;
}

/*//////////////////////////////////////////////////////////////////////*/

export function articletext(article, limit, url) {
  const state = article.content;
  const blocks = state?.blocks ?? [{text: article.text || article.preview || ""}];
  const output = [];
  let remaining = limit;
  let truncated = !article.text && !!article.preview;
  for (const block of blocks) {
    const characters = Array.from(block?.text ?? "");
    if (!characters.some((character) => character.trim())) continue;
    const clipped = characters.length > remaining;
    const text = clipped ? characters.slice(0, remaining).join("").trimEnd() : block.text;
    if (text) output.push(articleblock(block, text, state?.entityMap ?? state?.entity_map));
    if (clipped) {
      truncated = true;
      break;
    }
    remaining = Math.max(0, remaining - characters.length - 2);
  }
  const body = limitNewlines(output.join("\n\n")).trim();
  return truncated && url ? [body.replace(/(?:…|\.{3})$/, ""), "… " + linkedText("Show more", url)].filter(Boolean).join("\n\n") : body;
}
