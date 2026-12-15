"""Keep the Cloudflare 1010 exception separate from proxy authorization."""
import io
import runpy
import unittest
from email.message import Message
from pathlib import Path

verify_denial = runpy.run_path(str(Path(__file__).with_name("check-edge.py")))["verify_denial"]
BIC = b"error code: 1010\n"


def response(status, body, server="cloudflare", mime="text/plain; charset=UTF-8"):
    result = io.BytesIO(body)
    result.status = status
    result.headers = Message()
    result.headers["Server"] = server
    result.headers["Content-Type"] = mime
    return result


class DenialTests(unittest.TestCase):
    def test_exact_edge_denial_only(self):
        verify_denial(response(403, BIC), False, False)
        for reply in [response(403, BIC + b"x"), response(403, BIC, server="origin"),
                      response(403, BIC, mime="text/html"), response(403, b"login"),
                      response(200, BIC), response(404, BIC)]:
            with self.subTest(reply=reply), self.assertRaises(ValueError):
                verify_denial(reply, False, False)

    def test_proxy_probe_requires_empty_404(self):
        verify_denial(response(404, b""), False, True)
        for status, body in [(200, b""), (403, BIC), (403, b""), (404, b"x")]:
            with self.subTest(status=status, body=body), self.assertRaises(ValueError):
                verify_denial(response(status, body), False, True)

    def test_local_proxy_cannot_claim_cloudflare_denial(self):
        verify_denial(response(404, b""), True, False)
        with self.assertRaises(ValueError):
            verify_denial(response(403, BIC), True, False)


if __name__ == "__main__":
    unittest.main()
