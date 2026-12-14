import argparse
import functools
import http.server
import re
import shutil
import subprocess
import threading
import urllib.error
import urllib.request


limit = 8_000_000
slots = threading.BoundedSemaphore(2)


class localonly(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def source(asset):
    return f"https://video.twimg.com/tweet_video/{asset}.mp4"


@functools.lru_cache(maxsize=4)
def convert(asset, ffmpeg):
    opener = urllib.request.build_opener(localonly())
    with opener.open(source(asset), timeout=5) as response:
        if response.headers.get_content_type() != "video/mp4":
            raise ValueError("unexpected source type")
        clip = response.read(limit + 1)
    if len(clip) > limit:
        raise ValueError("source exceeds size limit")

    filters = ("fps=12,scale='min(480,iw)':-2,split[a][b];"
               "[a]palettegen=stats_mode=single[p];[b][p]paletteuse=new=1")
    result = subprocess.run([
        ffmpeg, "-hide_banner", "-loglevel", "error", "-protocol_whitelist", "pipe",
        "-f", "mov", "-threads", "1", "-i", "pipe:0", "-an", "-sn",
        "-filter_complex_threads", "1", "-filter_complex", filters,
        "-loop", "0", "-fs", str(limit), "-f", "gif", "pipe:1",
    ], input=clip, capture_output=True, timeout=10, check=True)
    image = result.stdout
    if len(image) >= limit or not image.startswith(b"GIF89a") or not image.endswith(b"\x3b"):
        raise ValueError("conversion did not produce a complete GIF within the size limit")
    return image


#//////////////////////////////////////////////////////////////////////#


class handler(http.server.BaseHTTPRequestHandler):
    def do_HEAD(self):
        self.servegif(False)

    def do_GET(self):
        self.servegif(True)

    def servegif(self, sendbody):
        match = re.fullmatch(r"/gif/([\w-]{1,80})\.gif", self.path, re.ASCII)
        if not match:
            self.send_error(404)
            return
        asset = match[1]
        image = None
        if slots.acquire(blocking=False):
            try:
                image = convert(asset, self.server.ffmpeg)
            except (OSError, ValueError, subprocess.SubprocessError) as error:
                self.log_error("conversion failed for %s (%s)", asset, type(error).__name__)
            finally:
                slots.release()
        if image is None:
            self.send_response(302)
            self.send_header("Location", source(asset))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "image/gif")
        self.send_header("Content-Length", str(len(image)))
        self.send_header("Cache-Control", "public, max-age=86400")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        if sendbody:
            self.wfile.write(image)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", default=8788, type=int)
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()
    ffmpeg = shutil.which(args.ffmpeg)
    if not ffmpeg:
        parser.error("ffmpeg was not found")
    with http.server.ThreadingHTTPServer((args.host, args.port), handler) as server:
        server.ffmpeg = ffmpeg
        server.serve_forever()


if __name__ == "__main__":
    main()
