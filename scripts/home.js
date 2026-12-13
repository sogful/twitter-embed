import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import {marked} from "marked";

const output = new URL("../.wrangler/home/", import.meta.url);
const source = new URL("../", import.meta.url);
const readme = await readFile(new URL("README.md", source), "utf8");

await mkdir(new URL("assets/", output), {recursive: true});
await Promise.all([
  copyFile(new URL("assets/logo.svg", source), new URL("assets/logo.svg", output)),
  copyFile(new URL("assets/lol.webp", source), new URL("assets/lol.webp", output)),
  writeFile(new URL("index.html", output), `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; base-uri 'none'">
  <title>twitter embeds enhanced</title>
  <style>
    :root {
      color-scheme: dark;
      background: #000; color: #e7e9ea;
      font: 1rem/1.6 system-ui, sans-serif;
    }
    main {
      max-width: 48rem; padding: 2rem 1.25rem 3rem;
      margin: auto; overflow-wrap: anywhere;
    }
    a {color: #1d9bf0}
    img {max-width: 100%; height: auto}
    code {font-family: ui-monospace, monospace}
    pre {
      background: #16181c; border-radius: .5rem;
      padding: 1rem; overflow: auto;
    }
  </style>
</head>
<body>
  <main>
${marked.parse(readme)}
  </main>
</body>
</html>
`),
]);
