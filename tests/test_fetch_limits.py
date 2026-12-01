"""Size limits on what is read from an audited site. Local servers only; no outside network."""
import contextlib
import gzip
import importlib.util
import io
import json
import os
import sys
import tempfile
import threading
import tracemalloc
import types
import unittest
import zlib
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from unittest import mock

SCRIPTS = Path(__file__).resolve().parents[1] / "skills" / "cro" / "scripts"
sys.path.insert(0, str(SCRIPTS))


def load(name):
    spec = importlib.util.spec_from_file_location(f"{name}_limits", SCRIPTS / f"{name}.py")
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


try:
    import requests  # noqa: F401
    HAVE_REQUESTS = True
except ImportError:
    HAVE_REQUESTS = False

MB = 1024 * 1024
PAGE = b"<title>Shop</title>" + b"<p>Great shoes made from wool for everyday comfort.</p>" * 4000


def packed(data_or_zeros, window):
    """Compress bytes, or that many zero bytes without ever holding them all."""
    squeeze = zlib.compressobj(9, zlib.DEFLATED, window)
    if isinstance(data_or_zeros, int):
        parts = [squeeze.compress(bytes(MB)) for _ in range(data_or_zeros // MB)]
    else:
        parts = [squeeze.compress(data_or_zeros)]
    return b"".join(parts) + squeeze.flush()


GZIP, ZLIB, RAW = 16 + zlib.MAX_WBITS, zlib.MAX_WBITS, -zlib.MAX_WBITS


class Site(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def do_GET(self):
        status, headers, body, chunked = self.server.routes[self.path]
        self.send_response(status)
        for name, value in headers.items():
            self.send_header(name, value)
        if chunked:
            self.send_header("Transfer-Encoding", "chunked")
        else:
            self.send_header("Content-Length", str(len(body)))
        self.send_header("Connection", "close")
        self.end_headers()
        if chunked:
            for at in range(0, len(body), 60000):
                piece = body[at:at + 60000]
                self.wfile.write(b"%x\r\n%s\r\n" % (len(piece), piece))
            self.wfile.write(b"0\r\n\r\n")
        else:
            self.wfile.write(body)

    def log_message(self, *args):
        pass


class Server(ThreadingHTTPServer):
    daemon_threads = True

    def handle_error(self, request, client_address):
        pass  # the fetch hangs up on a response it refuses


@unittest.skipUnless(HAVE_REQUESTS, "requests not installed")
class BodyLimit(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fp = load("fetch_page")

    def setUp(self):
        self.server = Server(("127.0.0.1", 0), Site)
        self.server.routes = {}
        threading.Thread(target=self.server.serve_forever, kwargs={"poll_interval": 0.01}, daemon=True).start()
        env = {k: v for k, v in os.environ.items() if not k.lower().endswith("_proxy")}
        env["NO_PROXY"] = "big.test"
        # "big.test" stands in for a public site that is really the local server.
        for patch in (mock.patch.dict(os.environ, env, clear=True),
                      mock.patch.object(self.fp, "resolve_and_check", return_value="127.0.0.1")):
            patch.start()
            self.addCleanup(patch.stop)

    def tearDown(self):
        self.server.shutdown()
        self.server.server_close()

    def fetch(self, body, encoding=None, status=200, chunked=False, headers=None, path="/"):
        headers = {"Content-Type": "text/html; charset=utf-8", **(headers or {})}
        if encoding:
            headers["Content-Encoding"] = encoding
        self.server.routes[path] = (status, headers, body, chunked)
        return self.fp.fetch_page(f"http://big.test:{self.server.server_port}{path}", timeout=10)

    def peak_while(self, work):
        tracemalloc.start()
        try:
            work()
            return tracemalloc.get_traced_memory()[1]
        finally:
            tracemalloc.stop()

    def test_small_compressed_response_cannot_fill_memory(self):
        for encoding, window in (("gzip", GZIP), ("x-gzip", GZIP), ("deflate", ZLIB), ("deflate", RAW)):
            with self.subTest(encoding=encoding, window=window):
                bomb = packed(200 * MB, window)
                self.assertLess(len(bomb), MB)

                def work():
                    with self.assertRaisesRegex(self.fp.PageTooLarge, "larger than 10 MB"):
                        self.fetch(bomb, encoding)

                self.assertLess(self.peak_while(work), 50 * MB)

    def test_large_plain_response_is_refused_not_cut_short(self):
        for chunked in (False, True):
            with self.subTest(chunked=chunked), self.assertRaises(self.fp.PageTooLarge):
                self.fetch(b"a" * (self.fp.MAX_BODY_BYTES + 1), chunked=chunked)

    def test_limit_counts_across_gzip_members(self):
        member = packed(6 * MB, GZIP)
        with self.assertRaises(self.fp.PageTooLarge):
            self.fetch(member + member, "gzip")

    def test_response_at_the_limit_is_read_whole(self):
        for body, encoding in ((b"a" * self.fp.MAX_BODY_BYTES, None),
                               (packed(self.fp.MAX_BODY_BYTES, GZIP), "gzip")):
            with self.subTest(encoding=encoding):
                self.assertEqual(self.fetch(body, encoding)["content_length"], self.fp.MAX_BODY_BYTES)

    def test_ordinary_responses_read_as_before(self):
        half = len(PAGE) // 2
        cases = (
            ("plain", PAGE, None), ("identity", PAGE, "identity"), ("unknown word", PAGE, "utf-8"),
            ("gzip", packed(PAGE, GZIP), "gzip"), ("upper case", packed(PAGE, GZIP), "GZIP"),
            ("two members", packed(PAGE[:half], GZIP) + packed(PAGE[half:], GZIP), "gzip"),
            ("trailing zeros", packed(PAGE, GZIP) + bytes(64), "gzip"),
            ("zlib deflate", packed(PAGE, ZLIB), "deflate"), ("raw deflate", packed(PAGE, RAW), "deflate"),
        )
        for name, body, encoding in cases:
            for chunked in (False, True):
                with self.subTest(name, chunked=chunked):
                    result = self.fetch(body, encoding, chunked=chunked)
                    self.assertEqual(result["html"], PAGE.decode())
                    self.assertEqual(result["content_length"], len(PAGE))

    def test_last_byte_arriving_alone_is_not_lost(self):
        # One stored (uncompressed) deflate block, built by hand so that the second 64 KB read
        # holds exactly one byte, and that byte is page text.
        data = b"b" * (65536 + 1 - 5)
        size = len(data).to_bytes(2, "little")
        body = b"\x01" + size + bytes(b ^ 0xFF for b in size) + data
        self.assertEqual(len(body), 65537)
        self.assertEqual(self.fetch(body, "deflate")["html"], data.decode())

    def test_unreadable_compression_is_an_error(self):
        for body, encoding in ((b"junk", "br"), (b"junk", "zstd"), (b"junk", "gzip, gzip"), (b"not gzip", "gzip")):
            with self.subTest(encoding=encoding), self.assertRaises(RuntimeError):
                self.fetch(body, encoding)

    def test_redirect_body_is_never_read(self):
        self.server.routes["/end"] = (200, {}, PAGE, False)
        bomb = packed(200 * MB, GZIP)
        results = []
        peak = self.peak_while(lambda: results.append(
            self.fetch(bomb, "gzip", status=302, headers={"Location": "/end", "Set-Cookie": "seen=1"})))
        self.assertTrue(results[0]["final_url"].endswith("/end"))
        self.assertEqual(results[0]["status_code"], 200)
        self.assertLess(peak, 50 * MB)


def fake_playwright(html, status=200):
    """Stands in for playwright.sync_api, so that no browser is needed."""
    page = mock.Mock(url="https://public.example/")
    page.content.return_value = html
    page.goto.return_value = mock.Mock(status=status, headers={})
    browser = mock.Mock()
    browser.new_context.return_value.new_page.return_value = page

    @contextlib.contextmanager
    def sync_playwright():
        yield mock.Mock()

    module = types.ModuleType("playwright.sync_api")
    module.sync_playwright = sync_playwright
    return module, browser


@unittest.skipUnless(HAVE_REQUESTS, "requests not installed")
class RenderedLimit(unittest.TestCase):
    def setUp(self):
        self.fp = load("fetch_page")
        module, self.browser = fake_playwright("<p>" + "a" * self.fp.MAX_BODY_BYTES)
        for patch in (mock.patch.dict(sys.modules, {"playwright": types.ModuleType("playwright"),
                                                    "playwright.sync_api": module}),
                      mock.patch.object(self.fp, "launch_chromium", return_value=self.browser),
                      mock.patch.object(self.fp, "resolve_and_check", return_value="93.184.216.34")):
            patch.start()
            self.addCleanup(patch.stop)

    def test_oversize_rendered_page_is_refused(self):
        with self.assertRaisesRegex(self.fp.PageTooLarge, "Rendered page"):
            self.fp.render_page("https://public.example/")
        self.browser.close.assert_called_once()

    def test_render_command_saves_nothing_and_does_not_fall_back_to_plain_html(self):
        with tempfile.TemporaryDirectory() as folder:
            out = os.path.join(folder, "page.html")
            printed = io.StringIO()
            argv = ["fetch_page.py", "https://public.example/", "--render", "--output", out, "--json"]
            with mock.patch.object(sys, "argv", argv), mock.patch.object(self.fp, "fetch_page") as plain, \
                 contextlib.redirect_stdout(printed), contextlib.redirect_stderr(io.StringIO()), \
                 self.assertRaises(SystemExit) as stop:
                plain.return_value = {"url": "u", "final_url": "u", "status_code": 200, "headers": {},
                                      "html": "<p>plain</p>", "response_time_ms": 1, "resolved_ip": None,
                                      "content_length": 12, "encoding": "utf-8"}
                self.fp.main()
            self.assertEqual(stop.exception.code, 1)
            self.assertIn("larger than 10 MB", json.loads(printed.getvalue())["error"])
            self.assertFalse(os.path.exists(out))
            plain.assert_not_called()


@unittest.skipUnless(HAVE_REQUESTS, "requests not installed")
class GapsAreRecorded(unittest.TestCase):
    HOME = {"final_url": "https://shop.example/", "status_code": 200,
            "html": '<a href="/pricing">Pricing</a>'}

    def setUp(self):
        self.crawl = load("crawl_site")
        self.fp = self.crawl.fp

    def too_large(self, url):
        return self.fp.PageTooLarge("Response", url)

    def run_crawl(self, pages):
        def fetch(url, **kw):
            if url not in pages:
                raise RuntimeError("not found")
            if pages[url] is None:
                raise self.too_large(url)
            return pages[url]

        with mock.patch.object(self.fp, "fetch_page", side_effect=fetch), \
             mock.patch.object(self.fp, "render_page", side_effect=self.too_large("https://shop.example/")):
            return self.crawl.crawl("https://shop.example/")

    def test_oversize_render_and_sitemap_are_gaps(self):
        result = self.run_crawl({"https://shop.example/": self.HOME, "https://shop.example/sitemap.xml": None})
        self.assertEqual(len(result["gaps"]), 2)
        self.assertIn("plain HTML", result["gaps"][0])
        self.assertIn("sitemap not read", result["gaps"][1])
        self.assertIn("pricing", result["pages"])

    def test_oversize_child_sitemap_is_a_gap_and_the_others_are_read(self):
        index = "<loc>https://shop.example/a.xml</loc><loc>https://shop.example/b.xml</loc>"
        result = self.run_crawl({
            "https://shop.example/": self.HOME,
            "https://shop.example/sitemap.xml": {"html": index},
            "https://shop.example/a.xml": None,
            "https://shop.example/b.xml": {"html": "<loc>https://shop.example/contact</loc>"},
        })
        self.assertTrue(any("child sitemap not read" in gap and "a.xml" in gap for gap in result["gaps"]))
        self.assertIn("contact", result["pages"])

    def test_capture_records_a_rendered_page_that_was_not_saved(self):
        capture = load("capture")
        reason = str(self.too_large("https://shop.example/"))

        def run(args, out=None):
            if out:
                with open(out, "w", encoding="utf-8") as f:
                    json.dump({"error": reason} if "--render" in args else {}, f)
            return mock.Mock(returncode=1 if "--render" in args else 0, stdout="", stderr="")

        with tempfile.TemporaryDirectory() as folder:
            argv = ["capture.py", "https://shop.example/", folder, "--no-speed"]
            with mock.patch.object(capture, "run", side_effect=run), mock.patch.object(sys, "argv", argv), \
                 contextlib.redirect_stdout(io.StringIO()), self.assertRaises(SystemExit):
                capture.main()
            gaps = Path(folder, "gaps.txt").read_text(encoding="utf-8")
        self.assertIn("rendered page not saved", gaps)
        self.assertIn("larger than 10 MB", gaps)


if __name__ == "__main__":
    unittest.main()
