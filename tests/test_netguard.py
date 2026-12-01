"""netguard.py: the proxy that keeps capture browsers away from private addresses. No outside network."""
import os
import socket
import sys
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "skills", "cro", "scripts"))
import netenv  # noqa: E402
import netguard  # noqa: E402


def addresses(*ips):
    return lambda host, port, *a, **k: [(socket.AF_INET6 if ":" in ip else socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in ips]


class CheckTest(unittest.TestCase):
    def test_private_and_wrapped_addresses_are_refused(self):
        for ip in ("127.0.0.1", "10.0.0.5", "192.168.1.1", "169.254.169.254", "0.0.0.0", "::1", "fd00::1",
                   "::ffff:127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::"):
            with mock.patch("socket.getaddrinfo", addresses(ip)), self.assertRaises(netguard.Blocked, msg=ip):
                netguard.public_addresses("sneaky.example.com", 80)

    def test_one_private_answer_refuses_the_name(self):
        with mock.patch("socket.getaddrinfo", addresses("93.184.216.34", "127.0.0.1")), self.assertRaises(netguard.Blocked):
            netguard.public_addresses("mixed.example.com", 80)

    def test_public_address_is_returned_for_pinning(self):
        with mock.patch("socket.getaddrinfo", addresses("93.184.216.34")):
            self.assertEqual(netguard.public_addresses("example.com", 443)[0][1], ("93.184.216.34", 443))


class Recorder(BaseHTTPRequestHandler):
    def do_GET(self):
        self.server.seen.append((self.path, self.headers.get("Host"), self.headers.get("Proxy-Connection")))
        self.send_response(200)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *args):
        pass


class ProxyTest(unittest.TestCase):
    def setUp(self):
        self.site = ThreadingHTTPServer(("127.0.0.1", 0), Recorder)
        self.site.seen = []
        threading.Thread(target=self.site.serve_forever, daemon=True).start()
        self.port = self.site.server_address[1]

        def check(host, port):  # "public.test" stands in for a public site; everything else is checked for real
            if host == "public.test":
                return [(socket.AF_INET, ("127.0.0.1", port))]
            return netguard.public_addresses(host, port)

        self.proxy = netguard.serve(check)

    def tearDown(self):
        for server in (self.site, self.proxy):
            server.shutdown()
            server.server_close()

    def ask(self, head, then=b""):
        with socket.create_connection(self.proxy.server_address, timeout=5) as s:
            s.sendall(head.encode() + b"\r\n\r\n")
            out = s.recv(65536)
            if then and b" 200 " in out.split(b"\r\n")[0]:
                s.sendall(then)
                out = b""
            while True:
                chunk = s.recv(65536)
                if not chunk:
                    return out
                out += chunk

    def test_plain_request_is_forwarded_in_origin_form(self):
        reply = self.ask(f"GET http://public.test:{self.port}/a?b=1 HTTP/1.1\r\nHost: public.test:{self.port}\r\nProxy-Connection: keep-alive")
        self.assertIn(b"200", reply.split(b"\r\n")[0])
        self.assertTrue(reply.endswith(b"ok"))
        self.assertEqual(self.site.seen, [("/a?b=1", f"public.test:{self.port}", None)])

    def test_tunnel_is_relayed(self):
        reply = self.ask(f"CONNECT public.test:{self.port} HTTP/1.1", then=b"GET /t HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n")
        self.assertTrue(reply.endswith(b"ok"))

    def test_private_targets_are_never_contacted(self):
        for head in (f"GET http://127.0.0.1:{self.port}/secret HTTP/1.1", f"GET http://localhost:{self.port}/secret HTTP/1.1",
                     f"CONNECT 127.0.0.1:{self.port} HTTP/1.1", f"CONNECT [::1]:{self.port} HTTP/1.1"):
            self.assertIn(b"403", self.ask(head).split(b"\r\n")[0], head)
        self.assertEqual(self.site.seen, [])

    def test_nonsense_is_refused(self):
        for head in ("GET /relative HTTP/1.1", "GET ftp://public.test/ HTTP/1.1", "CONNECT nowhere HTTP/1.1", "rubbish"):
            self.assertIn(b"40", self.ask(head).split(b"\r\n")[0], head)


class LaunchTest(unittest.TestCase):
    def launch(self, env, **kw):
        seen = {}
        pw = mock.Mock()
        pw.chromium.launch.side_effect = lambda **k: seen.update(k)
        with mock.patch.dict(os.environ, env, clear=True):
            netenv.launch_chromium(pw, **kw)
        return seen

    def test_guarded_launch_sends_everything_through_the_guard(self):
        seen = self.launch({}, guard=True)
        self.assertTrue(seen["proxy"]["server"].startswith("http://127.0.0.1:"))
        self.assertEqual(seen["proxy"]["bypass"], "<-loopback>")
        self.assertIn("--force-webrtc-ip-handling-policy=disable_non_proxied_udp", seen["args"])
        self.assertNotIn("guard", seen)

    def test_unguarded_launch_is_unchanged(self):
        self.assertEqual(self.launch({}), {"headless": True})

    def test_environment_proxy_is_kept(self):
        seen = self.launch({"HTTPS_PROXY": "http://proxy.example.com:8080"}, guard=True)
        self.assertEqual(seen["proxy"]["server"], "http://proxy.example.com:8080")


if __name__ == "__main__":
    unittest.main()
