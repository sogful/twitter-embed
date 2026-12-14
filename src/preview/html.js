import {escapeHtml} from "./format.js";
import {guestLink} from "../routes.js";

export function pageHtml({
  title,
  description,
  image,
  twitterImage,
  color,
  currentUrl,
  originalUrl,
  componentEmbed,
  guest = false,
}) {
  if (guest) originalUrl = guestLink(originalUrl);
  const safeTitle = String(title).slice(0, 256);
  const shortened = description.length > 4000;
  const safeDescription = shortened ? description.slice(0, 3999).trimEnd() : description;
  const bodyDescription = escapeHtml(safeDescription).replaceAll("\n", "<br>");
  const more = shortened
    ? `… <a href="${escapeHtml(originalUrl)}" rel="noopener noreferrer">Show more</a>`
    : "";
  const tags = [
    ["property", "og:type", "website"],
    ["property", "og:site_name", "twitter"],
    ["property", "og:title", safeTitle],
    ["property", "og:description", safeDescription],
    ["property", "og:url", currentUrl],
    ["name", "description", safeDescription],
    ["name", "twitter:card", "summary_large_image"],
    ["name", "twitter:title", safeTitle],
    ["name", "twitter:description", safeDescription],
  ];

  if (image) {
    tags.push(["property", "og:image", image]);
    tags.push(["name", "twitter:image", twitterImage ?? image]);
    tags.push(["property", "og:image:alt", safeTitle]);
  }
  if (color) tags.push(["name", "theme-color", color]);

  const metadata = tags
    .map(([attribute, name, content]) => `<meta ${attribute}="${escapeHtml(name)}" content="${escapeHtml(content)}">`)
    .join("\n    ");
  const componentScript = componentEmbed
    ? `<script id="discord:component-embed" type="application/json">${componentEmbed}</script>`
    : "";

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta name="robots" content="noindex">
    ${metadata}
    ${componentScript}
    <link rel="canonical" href="${escapeHtml(currentUrl)}">
    <title>${escapeHtml(safeTitle)}</title>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(safeTitle)}</h1>
      <p>${bodyDescription}${more}</p>
      <p><a href="${escapeHtml(originalUrl)}" rel="noopener noreferrer">Open on twitter</a></p>
    </main>
  </body>
</html>`;
}

/*//////////////////////////////////////////////////////////////////////*/

export function isDiscordPreviewRequest(request) {
  return /discordbot|discord-embed/i.test(request.headers.get("user-agent") ?? "");
}

export function htmlResponse(html, status = 200) {
  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
      Vary: "User-Agent",
    },
  });
}

/*//////////////////////////////////////////////////////////////////////*/

export class UpstreamError extends Error {
  constructor(message, status, retryAfter = null) {
    super(message);
    this.name = "UpstreamError";
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function errorResponse(error) {
  const status =
    error instanceof UpstreamError && [404, 429, 503].includes(error.status)
      ? error.status
      : 502;
  const message =
    error instanceof UpstreamError
      ? error.message
      : "The twitter syndication service could not provide this preview.";
  const headers = {
    "Content-Type": "text/plain; charset=utf-8",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  };
  if (error instanceof UpstreamError && error.retryAfter) {
    headers["Retry-After"] = error.retryAfter;
  }
  return new Response(message, { status, headers });
}
