import {copyFile, mkdir, readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";

const directory = new URL("../.wrangler/gif/", import.meta.url);
const loader = fileURLToPath(import.meta.resolve("@ffmpeg/core"));
const wasm = fileURLToPath(import.meta.resolve("@ffmpeg/core/wasm"));
const core = await readFile(loader, "utf8");
const location = "scriptDirectory=self.location.href";
if (!core.includes(location)) throw new Error("unexpected FFmpeg loader");
await mkdir(directory, {recursive: true});
await Promise.all([
  writeFile(new URL("core.mjs", directory), core.replace(location, 'scriptDirectory=self.location?.href??""')),
  copyFile(wasm, new URL("core.wasm", directory)),
]);
