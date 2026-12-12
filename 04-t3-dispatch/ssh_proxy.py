#!/usr/bin/env python3
"""SSH ProxyCommand helper: HTTP CONNECT via the runtime proxy's Tailscale port (3130).
Usage in ssh config / -o ProxyCommand="python3 ssh_proxy.py %h %p"
Reads proxy host/credentials from HTTPS_PROXY env; never prints them."""
import base64
import os
import select
import socket
import sys
from urllib.parse import urlparse


def main() -> int:
    host, port = sys.argv[1], int(sys.argv[2])
    proxy = urlparse(os.environ["HTTPS_PROXY"])
    sock = socket.create_connection((proxy.hostname, 3130), timeout=30)
    req = f"CONNECT {host}:{port} HTTP/1.1\r\nHost: {host}:{port}\r\n"
    if proxy.username:
        cred = base64.b64encode(
            f"{proxy.username}:{proxy.password or ''}".encode()
        ).decode()
        req += f"Proxy-Authorization: Basic {cred}\r\n"
    req += "\r\n"
    sock.sendall(req.encode())
    buf = b""
    while b"\r\n\r\n" not in buf:
        chunk = sock.recv(4096)
        if not chunk:
            return 1
        buf += chunk
    status = buf.split(b"\r\n", 1)[0]
    if b" 200" not in status:
        sys.stderr.write(f"proxy CONNECT failed: {status.decode(errors='replace')}\n")
        return 1
    rest = buf.split(b"\r\n\r\n", 1)[1]
    if rest:
        os.write(1, rest)
    sock.setblocking(False)
    stdin_fd = sys.stdin.buffer.fileno()
    while True:
        readable, _, _ = select.select([stdin_fd, sock], [], [])
        if stdin_fd in readable:
            data = os.read(stdin_fd, 65536)
            if not data:
                break
            sock.sendall(data)
        if sock in readable:
            data = sock.recv(65536)
            if not data:
                break
            os.write(1, data)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
