"""Fetch a user-selected public page. Never follow embedded links or run page scripts."""

import http.client
import ipaddress
import socket
from html.parser import HTMLParser
from urllib.parse import urljoin, urlsplit


class Article(HTMLParser):
    ignored = {
        "script",
        "style",
        "nav",
        "footer",
        "head",
        "noscript",
        "svg",
        "template",
    }

    def __init__(self):
        super().__init__()
        self.hidden = 0
        self.text = []

    def handle_starttag(self, tag, attrs):
        if tag in self.ignored:
            self.hidden += 1
        elif (
            tag in {"p", "br", "div", "h1", "h2", "h3", "li", "section"}
            and not self.hidden
        ):
            self.text.append("\n")

    def handle_endtag(self, tag):
        if tag in self.ignored:
            self.hidden = max(0, self.hidden - 1)

    def handle_data(self, data):
        if not self.hidden:
            self.text.append(data)


def read_public(url):
    for _ in range(4):
        parts = urlsplit(url)
        if (
            parts.scheme not in ("https", "http")
            or not parts.hostname
            or parts.username
            or parts.password
        ):
            raise ValueError("Use a public HTTP or HTTPS page without credentials.")
        port = parts.port or (443 if parts.scheme == "https" else 80)
        if port not in (80, 443):
            raise ValueError("Public page reading supports ports 80 and 443.")
        addresses = socket.getaddrinfo(parts.hostname, port, type=socket.SOCK_STREAM)
        if not addresses or any(
            not ipaddress.ip_address(a[4][0]).is_global
            or ipaddress.ip_address(a[4][0]).is_multicast
            for a in addresses
        ):
            raise ValueError("Only public internet addresses can be read.")
        # Pin the validated destination while retaining the original TLS name and Host.
        ip = addresses[0][4][0]
        cls = (
            http.client.HTTPSConnection
            if parts.scheme == "https"
            else http.client.HTTPConnection
        )
        connection = cls(parts.hostname, port, timeout=8)
        connection._create_connection = lambda addr, timeout, source_address=None: (
            socket.create_connection((ip, port), timeout, source_address)
        )
        try:
            target = parts.path or "/"
            if parts.query:
                target += "?" + parts.query
            connection.request(
                "GET",
                target,
                headers={
                    "Accept": "text/html, text/plain",
                    "Accept-Encoding": "identity",
                    "User-Agent": "StudyFlow/2 local reader",
                },
            )
            response = connection.getresponse()
            if response.status in (301, 302, 303, 307, 308) and response.getheader(
                "Location"
            ):
                url = urljoin(url, response.getheader("Location"))
                continue
            if response.status != 200:
                raise ValueError(f"Page returned HTTP {response.status}.")
            mime = response.headers.get_content_type()
            if mime not in ("text/html", "text/plain"):
                raise ValueError("This URL did not return a readable web page.")
            raw = response.read(1500001)
            if len(raw) > 1500000:
                raise ValueError("Page exceeds the reader size limit.")
            text = raw.decode(
                response.headers.get_content_charset() or "utf-8", errors="replace"
            )
            if mime == "text/html":
                parser = Article()
                parser.feed(text)
                text = "".join(parser.text)
            text = "\n\n".join(
                " ".join(line.split()) for line in text.splitlines() if line.strip()
            )[:50000]
            if not text:
                raise ValueError("No readable text was found.")
            return {"url": url, "text": text}
        finally:
            connection.close()
    raise ValueError("Page redirected too many times.")
