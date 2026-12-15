"""Verify discovery from the stock Python client without credentials or redirects."""
import argparse
import json
import sys
import urllib.error
import urllib.request

HOST = "muse.omnikit.dpdns.org"
RESOURCE = "https://" + HOST + "/api/muse/v1"
ISSUER = RESOURCE + "/oauth"


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def require(ok, explanation):
    if not ok:
        raise ValueError(explanation)


def verify_denial(response, local, proxy_probe):
    if not local and not proxy_probe and response.status == 403:
        require(response.headers.get("Server", "").lower() == "cloudflare"
                and response.headers.get_content_type() == "text/plain"
                and response.read(18) == b"error code: 1010\n", "unexpected edge denial")
    else:
        if proxy_probe:
            require(response.status == 404, "expected proxy 404")
        require(response.status in (403, 404) and not response.read(1), "expected proxy denial")


def verify(local):
    base = "http://127.0.0.1:18546" if local else "https://" + HOST
    client = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    print("local" if local else "public", dict(client.addheaders)["User-agent"])
    denied = ["/", "/operator", "/api/companies", "/api/health", "/api/auth/get-session",
              "/assets/index.js"]
    probes = [(path, False) for path in ["/api/muse/v1/oauth/metadata", *denied]]
    if not local:
        # BIC may reject urllib before the proxy. Also require an empty proxy
        # denial on every private path with a separately identified client.
        probes.extend((path, True) for path in denied)
    for path, proxy_probe in probes:
        request = urllib.request.Request(base + path, headers={"Host": HOST})
        if proxy_probe:
            request.add_header("User-Agent", "OmniMuse-Edge-Check/1.0")
        try:
            response = client.open(request, timeout=30)
        except urllib.error.HTTPError as error:
            response = error
        with response:
            print("proxy" if proxy_probe else "default", path, response.status,
                  response.headers.get("Cache-Control", "missing"))
            headers = response.headers
            require(local or headers.get("CF-Ray"), "missing edge response")
            require("no-store" in headers.get("Cache-Control", "").lower().split(", "),
                    "expected no-store")
            require("Set-Cookie" not in headers and "Location" not in headers, "unexpected state")
            if path.endswith("/metadata"):
                require(response.status == 200 and headers.get_content_type() == "application/json",
                        "metadata unavailable")
                meta = json.loads(response.read(65536))
                require(meta["issuer"] == ISSUER and meta["resource"] == RESOURCE, "origin mismatch")
                for name, suffix in [("authorization", "authorize"), ("registration", "register"),
                                     ("token", "token"), ("revocation", "revoke")]:
                    require(meta[name + "_endpoint"] == ISSUER + "/" + suffix, "endpoint mismatch")
                require("S256" in meta["code_challenge_methods_supported"], "missing S256")
            else:
                verify_denial(response, local, proxy_probe)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--local", action="store_true")
    try:
        verify(parser.parse_args().local)
    except Exception as failure:
        sys.exit("edge check failed: " + (str(failure) if type(failure) is ValueError
                                         else type(failure).__name__))
