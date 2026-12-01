"""A local forward proxy that lets a capture browser reach public addresses only.

Playwright's request routing does not see redirect hops or WebSockets, so a hostile page could
send the browser to this computer or its network. Every connection a guarded browser makes goes
through here instead: the name is resolved once, every answer is checked, and the connection is
made to the checked address, so a second DNS answer cannot change the target."""
import ipaddress
import select
import socket
import socketserver
import threading
from urllib.parse import urlsplit

MAX_HEAD = 64 * 1024
IDLE_SECONDS = 60
# IPv6 ranges that carry an IPv4 address inside them.
WRAPPED = (ipaddress.ip_network("64:ff9b::/96"), ipaddress.ip_network("2002::/16"))


class Blocked(Exception):
    pass


def public_addresses(host, port):
    """[(family, sockaddr)] for host, or Blocked when any answer is not a public address."""
    from fetch_page import is_private_ip

    try:
        answers = socket.getaddrinfo(host, port, socket.AF_UNSPEC, socket.SOCK_STREAM)
    except (OSError, UnicodeError) as exc:
        raise Blocked(f"cannot resolve {host}: {exc}")
    for answer in answers:
        ip = answer[4][0]
        if is_private_ip(ip) or any(ipaddress.ip_address(ip.split("%")[0]) in net for net in WRAPPED):
            raise Blocked(f"{host} points to a private address")
    if not answers:
        raise Blocked(f"cannot resolve {host}")
    return [(answer[0], answer[4]) for answer in answers]


def _connect(addresses):
    error = OSError("no address")
    for family, address in addresses:
        sock = socket.socket(family, socket.SOCK_STREAM)
        sock.settimeout(20)
        try:
            sock.connect(address)
            return sock
        except OSError as exc:
            sock.close()
            error = exc
    raise error


def _relay(a, b):
    other = {a: b, b: a}
    while True:
        ready = select.select([a, b], [], [], IDLE_SECONDS)[0]
        if not ready:
            return
        for source in ready:
            data = source.recv(65536)
            if not data:
                return
            other[source].sendall(data)


class _Handler(socketserver.BaseRequestHandler):
    def reply(self, status):
        self.request.sendall(f"HTTP/1.1 {status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".encode())

    def handle(self):
        try:
            self.request.settimeout(IDLE_SECONDS)
            data = b""
            while b"\r\n\r\n" not in data:
                chunk = self.request.recv(65536)
                if not chunk or len(data) > MAX_HEAD:
                    return
                data += chunk
            head, rest = data.split(b"\r\n\r\n", 1)
            lines = head.decode("latin-1").split("\r\n")
            try:
                method, target, version = lines[0].split(" ")
                tunnel = method == "CONNECT"
                url = urlsplit("//" + target if tunnel else target)
                host, port = url.hostname, url.port if tunnel else (url.port or 80)
                if not host or not port or (not tunnel and url.scheme != "http"):
                    raise ValueError(target)
            except ValueError:
                return self.reply("400 Bad Request")
            try:
                upstream = _connect(self.server.check(host, port))
            except Blocked:
                return self.reply("403 Forbidden")
            except OSError:
                return self.reply("502 Bad Gateway")
            with upstream:
                if tunnel:
                    self.request.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
                else:
                    path = (url.path or "/") + (f"?{url.query}" if url.query else "")
                    headers = [h for h in lines[1:] if not h.lower().startswith(("proxy-", "connection:"))]
                    # One request per connection: the next one is checked afresh.
                    headers.append("Connection: close")
                    upstream.sendall("\r\n".join([f"{method} {path} {version}", *headers, "", ""]).encode("latin-1"))
                if rest:
                    upstream.sendall(rest)
                _relay(self.request, upstream)
        except OSError:
            pass  # either side went away


class _Server(socketserver.ThreadingTCPServer):
    daemon_threads = True
    request_queue_size = 128


def serve(check=public_addresses):
    """Start a proxy on a free loopback port and return the running server."""
    server = _Server(("127.0.0.1", 0), _Handler)
    server.check = check
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


_shared = None
_lock = threading.Lock()


def proxy_server_url():
    """The address of this process's shared guard, starting it on first use."""
    global _shared
    with _lock:
        if _shared is None:
            _shared = serve()
    return f"http://127.0.0.1:{_shared.server_address[1]}"
