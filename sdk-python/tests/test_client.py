"""Offline tests: a local stub server stands in for Hermes, so CI needs no network."""

import hashlib
import hmac
import json
import os
import socket
import sys
import threading
import time
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from hermesagg import DEFAULT_BASE_URL, Hermes, HermesError, verify_webhook  # noqa: E402

OK = {"data": [], "meta": {"network": "mainnet-beta", "asOf": "2026-12-07T00:00:00.000Z"}}


class Stub:
    """A tiny HTTP server that records each request and answers with the next canned reply."""

    def __init__(self):
        self.calls = []
        self.reply = (200, OK, {})
        self.delay = 0.0
        stub = self

        class Handler(BaseHTTPRequestHandler):
            def _answer(self):
                length = int(self.headers.get("Content-Length") or 0)
                body = self.rfile.read(length) if length else b""
                stub.calls.append({"method": self.command, "path": self.path, "headers": dict(self.headers), "body": body})
                if stub.delay:
                    time.sleep(stub.delay)
                status, payload, headers = stub.reply
                raw = payload if isinstance(payload, bytes) else json.dumps(payload).encode()
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                for key, value in headers.items():
                    self.send_header(key, value)
                self.end_headers()
                self.wfile.write(raw)

            do_GET = do_POST = do_DELETE = _answer

            def log_message(self, *args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.server.server_address[1]}/"
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def close(self):
        self.server.shutdown()
        self.server.server_close()


class ClientTest(unittest.TestCase):
    def setUp(self):
        self.stub = Stub()
        self.addCleanup(self.stub.close)

    def test_builds_each_endpoint_path_and_query(self):
        h = Hermes(base_url=self.stub.url)
        h.routes(token="SOL", top_rated=True)
        h.routes(top_rated=False)
        h.route("jito sol")
        h.history("jito", days=90)
        h.changes("kamino-sol")
        h.protocols()
        h.match("USDC", risk="moderate", horizon="6m", access="can-wait", amount=100)
        h.match("SOL", amount=2.5)
        h.fills()
        h.status()
        h.routes(mint="J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn")
        h.methodology()
        h.health()
        self.assertEqual(
            [c["path"] for c in self.stub.calls],
            [
                "/v1/routes?token=SOL&topRated=true",
                "/v1/routes",
                "/v1/routes/jito%20sol",
                "/v1/routes/jito/history?days=90",
                "/v1/routes/kamino-sol/changes",
                "/v1/protocols",
                "/v1/match?token=USDC&risk=moderate&horizon=6m&access=can-wait&amount=100",
                "/v1/match?token=SOL&amount=2.5",
                "/v1/swaps/fills",
                "/v1/status",
                "/v1/routes?mint=J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn",
                "/v1/methodology",
                "/v1/health",
            ],
        )
        self.assertTrue(all(c["method"] == "GET" for c in self.stub.calls))

    def test_returns_the_answer(self):
        self.stub.reply = (200, {"data": [{"id": "jito"}], "meta": {"count": 1}}, {})
        answer = Hermes(base_url=self.stub.url).routes()
        self.assertEqual(answer["data"][0]["id"], "jito")
        self.assertEqual(answer["meta"]["count"], 1)

    def test_badge_address_without_a_request(self):
        h = Hermes(base_url="https://api.example/")
        self.assertEqual(h.badge_url("jitosol"), "https://api.example/v1/badge/jitosol.svg")
        self.assertEqual(h.badge_url("kamino lend"), "https://api.example/v1/badge/kamino%20lend.svg")
        self.assertEqual(Hermes().base_url, DEFAULT_BASE_URL)

    def test_sends_the_key_only_when_given(self):
        Hermes(base_url=self.stub.url).status()
        Hermes(base_url=self.stub.url, api_key="hk_test_key_0123456789").status()
        headers = [{k.lower(): v for k, v in c["headers"].items()} for c in self.stub.calls]
        self.assertNotIn("x-api-key", headers[0])
        self.assertEqual(headers[1]["x-api-key"], "hk_test_key_0123456789")
        self.assertTrue(headers[0]["user-agent"].startswith("hermesagg-python/"))

    def test_errors_carry_status_code_and_message(self):
        self.stub.reply = (404, {"error": {"code": "not_found", "message": "Unknown route."}}, {})
        with self.assertRaises(HermesError) as caught:
            Hermes(base_url=self.stub.url).route("nope")
        self.assertEqual((caught.exception.status, caught.exception.code, str(caught.exception)), (404, "not_found", "Unknown route."))

    def test_rate_limit_carries_retry_after(self):
        self.stub.reply = (429, {"error": {"code": "rate_limited", "message": "Too many requests."}}, {"RateLimit-Reset": "17"})
        with self.assertRaises(HermesError) as caught:
            Hermes(base_url=self.stub.url).routes()
        self.assertEqual((caught.exception.code, caught.exception.retry_after), ("rate_limited", 17.0))

    def test_a_page_that_is_not_json(self):
        self.stub.reply = (502, b"<html>Bad gateway</html>", {})
        with self.assertRaises(HermesError) as caught:
            Hermes(base_url=self.stub.url).routes()
        self.assertEqual((caught.exception.status, caught.exception.code), (502, "http_502"))
        self.stub.reply = (200, b"not json", {})
        with self.assertRaises(HermesError) as caught:
            Hermes(base_url=self.stub.url).routes()
        self.assertEqual(caught.exception.code, "bad_response")

    def test_timeout_and_network(self):
        self.stub.delay = 1.0
        with self.assertRaises(HermesError) as caught:
            Hermes(base_url=self.stub.url, timeout=0.2).routes()
        self.assertEqual((caught.exception.status, caught.exception.code), (0, "timeout"))
        sock = socket.socket()
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        sock.close()
        with self.assertRaises(HermesError) as caught:
            Hermes(base_url=f"http://127.0.0.1:{port}").routes()
        self.assertEqual((caught.exception.status, caught.exception.code), (0, "network"))

    def test_webhook_calls(self):
        h = Hermes(base_url=self.stub.url, api_key="hk_test_key_0123456789")
        h.webhooks.events()
        h.webhooks.list()
        h.webhooks.create("https://yourapp.example/hermes", events=["depeg"], routes=["jitosol"])
        h.webhooks.create("https://yourapp.example/all")
        h.webhooks.delete("wh_1 2")
        h.webhooks.test("wh_1")
        calls = self.stub.calls
        self.assertEqual(
            [(c["method"], c["path"]) for c in calls],
            [
                ("GET", "/v1/webhooks/events"),
                ("GET", "/v1/webhooks"),
                ("POST", "/v1/webhooks"),
                ("POST", "/v1/webhooks"),
                ("DELETE", "/v1/webhooks/wh_1%202"),
                ("POST", "/v1/webhooks/wh_1/test"),
            ],
        )
        self.assertEqual(json.loads(calls[2]["body"]), {"url": "https://yourapp.example/hermes", "events": ["depeg"], "routes": ["jitosol"]})
        self.assertEqual(json.loads(calls[3]["body"]), {"url": "https://yourapp.example/all"})
        self.assertEqual({k.lower(): v for k, v in calls[2]["headers"].items()}["content-type"], "application/json")


class VerifyWebhookTest(unittest.TestCase):
    secret = "whsec_test_secret"
    body = json.dumps({"id": "evt_1", "type": "depeg", "data": {"discount": 0.012}}, separators=(",", ":"))
    now = 1_796_000_000

    def sign(self, body, t=None, secret=None):
        t = self.now if t is None else t
        mac = hmac.new((secret or self.secret).encode(), f"{t}.{body}".encode(), hashlib.sha256).hexdigest()
        return f"t={t},v1={mac}"

    def test_accepts_a_good_post(self):
        self.assertEqual(verify_webhook(self.body, self.sign(self.body), self.secret, now=self.now)["type"], "depeg")
        self.assertEqual(verify_webhook(self.body.encode(), self.sign(self.body), self.secret, now=self.now)["id"], "evt_1")

    def test_refuses_forged_stale_and_missing(self):
        cases = [
            (self.body.replace("0.012", "0.5"), self.sign(self.body), self.now, "bad_signature"),
            (self.body, self.sign(self.body, secret="whsec_other"), self.now, "bad_signature"),
            (self.body, self.sign(self.body), self.now + 600, "stale_signature"),
            (self.body, None, self.now, "bad_signature"),
            (self.body, "t=abc,v1=zz", self.now, "bad_signature"),
        ]
        for body, header, now, code in cases:
            with self.assertRaises(HermesError) as caught:
                verify_webhook(body, header, self.secret, now=now)
            self.assertEqual(caught.exception.code, code)

    def test_matches_the_typescript_sdk(self):
        # The same post signed the way Hermes signs (services/webhooks.ts) and the TypeScript SDK checks it
        header = "t=1796000000,v1=" + hmac.new(b"whsec_test_secret", b"1796000000." + self.body.encode(), hashlib.sha256).hexdigest()
        self.assertEqual(verify_webhook(self.body, header, self.secret, now=self.now + 299)["data"]["discount"], 0.012)


if __name__ == "__main__":
    unittest.main()
