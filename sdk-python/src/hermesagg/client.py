"""A client for the Hermes public API. Standard library only."""

from __future__ import annotations

import hashlib
import hmac
import json
import socket
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, Iterable, Mapping, Optional, Union

__all__ = ["DEFAULT_BASE_URL", "Hermes", "HermesError", "verify_webhook", "__version__"]

__version__ = "1.1.0"
DEFAULT_BASE_URL = "https://api.hermesagg.xyz"

Answer = Dict[str, Any]


class HermesError(Exception):
    """An answer from Hermes that wasn't a success, or no answer at all.

    status: the HTTP status, or 0 when no answer came.
    code: Hermes's error code: not_found, bad_token, rate_limited, timeout, network...
    retry_after: for a 429, seconds until the limit resets, when Hermes said.
    """

    def __init__(self, status: int, code: str, message: str, retry_after: Optional[float] = None) -> None:
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.retry_after = retry_after

    def __repr__(self) -> str:
        return f"HermesError(status={self.status}, code={self.code!r}, message={self.message!r})"


def _quote(value: str) -> str:
    return urllib.parse.quote(str(value), safe="")


class _Webhooks:
    """Hermes posts to your HTTPS address when something changes on a route you follow, so you never poll.

    Every method but events() needs an API key. Check each post with verify_webhook().
    """

    def __init__(self, client: "Hermes") -> None:
        self._client = client

    def events(self) -> Answer:
        """What a webhook can follow. No key needed."""
        return self._client._request("GET", "/v1/webhooks/events")

    def list(self) -> Answer:
        """Your key's webhooks."""
        return self._client._request("GET", "/v1/webhooks")

    def create(self, url: str, events: Optional[Iterable[str]] = None, routes: Optional[Iterable[str]] = None) -> Answer:
        """A new webhook. events: every event when left out. routes: ids, page slugs or a staking or jl token's mint,
        every route when left out. The answer carries the secret that signs its posts, once: keep it."""
        body: Dict[str, Any] = {"url": url}
        if events is not None:
            body["events"] = list(events)
        if routes is not None:
            body["routes"] = list(routes)
        return self._client._request("POST", "/v1/webhooks", json_body=body)

    def delete(self, webhook_id: str) -> Answer:
        """Stop and delete a webhook."""
        return self._client._request("DELETE", f"/v1/webhooks/{_quote(webhook_id)}")

    def test(self, webhook_id: str) -> Answer:
        """A signed ping now. A webhook turned off after failures comes back on when it lands."""
        return self._client._request("POST", f"/v1/webhooks/{_quote(webhook_id)}/test")


class Hermes:
    """The Hermes public API: every Solana yield route Hermes routes to, with its live rate, Safety Score part by
    part, market terms, backing check, exit cost and swap depth. Read only, plus webhooks with a key.

    Every method returns the answer as a dict: {"data": ..., "meta": ...}.

        hermes = Hermes()
        routes = hermes.routes(token="SOL", top_rated=True)["data"]

    api_key: a key from Hermes. Raises the limit from 60 to 600 requests a minute and lets you register webhooks.
    timeout: seconds to wait. Default 20: the API may take a few seconds to wake.
    """

    def __init__(self, api_key: Optional[str] = None, base_url: str = DEFAULT_BASE_URL, timeout: float = 20.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self.timeout = timeout
        self.webhooks = _Webhooks(self)

    def routes(self, token: Optional[str] = None, top_rated: bool = False, mint: Optional[str] = None) -> Answer:
        """Every live route, Safety Score first, then APY. mint: a deposit token's mint lists every route for it, a
        staking or jl token's mint the one route that gives it."""
        return self._request("GET", "/v1/routes", {"token": token, "topRated": True if top_rated else None, "mint": mint})

    def route(self, route_id: str) -> Answer:
        """One route by its id (jito), page slug (jitosol) or the mint of the token it gives, with its swap depth."""
        return self._request("GET", f"/v1/routes/{_quote(route_id)}")

    def history(self, route_id: str, days: Optional[int] = None) -> Answer:
        """APY, TVL, deposits and the Safety Score over 7, 30 or 90 days from Hermes's own readings."""
        return self._request("GET", f"/v1/routes/{_quote(route_id)}/history", {"days": days})

    def changes(self, route_id: str) -> Answer:
        """Every change to a route's market parameters in the last 90 days: limits, LTVs, fees, price feeds."""
        return self._request("GET", f"/v1/routes/{_quote(route_id)}/changes")

    def protocols(self) -> Answer:
        """Each protocol's routes, score range, worst backing check and incidents."""
        return self._request("GET", "/v1/protocols")

    def match(
        self,
        token: str,
        risk: Optional[str] = None,
        horizon: Optional[str] = None,
        access: Optional[str] = None,
        amount: Optional[float] = None,
    ) -> Answer:
        """The routes that fit a risk (low, moderate, any), horizon (1m, 6m, 1y) and access need (any-day,
        can-wait), ranked by what the amount leaves after the exit cost."""
        return self._request("GET", "/v1/match", {"token": token, "risk": risk, "horizon": horizon, "access": access, "amount": amount})

    def fills(self) -> Answer:
        """What Hermes's own swaps filled at against their quotes over 30 days, pairs with 5 or more landed."""
        return self._request("GET", "/v1/swaps/fills")

    def methodology(self) -> Answer:
        """How the Safety Score is worked out today, its live settings and every change to the method."""
        return self._request("GET", "/v1/methodology")

    def status(self) -> Answer:
        """Whether Hermes takes deposits right now, and its banner."""
        return self._request("GET", "/v1/status")

    def health(self) -> Answer:
        """Whether Hermes is working right now (the API, live rates, rate history, deposits), and its uptime over 90
        days from its own record: a mark every 5 minutes the API ran."""
        return self._request("GET", "/v1/health")

    def solana_watch(self, tokens: bool = False) -> Answer:
        """The Solana-wide watch: every staking token over 1,000 SOL, every token Sanctum Infinity holds and every
        collateral token behind a lending route, read from its stake pool every 15 seconds. Open signs, each with the
        Hermes routes exposed to it. tokens=True adds every token watched and its last reading."""
        return self._request("GET", "/v1/watch", {"tokens": "true" if tokens else None})

    def badge_url(self, route_id: str) -> str:
        """The address of a route's Safety badge, an SVG to show with <img>. Builds the URL only, no request. Link
        the image to the route's page (links.page), so readers can see how the score was worked out."""
        return f"{self.base_url}/v1/badge/{_quote(route_id)}.svg"

    # ---------- HTTP ----------

    def _request(
        self,
        method: str,
        path: str,
        query: Optional[Mapping[str, Any]] = None,
        json_body: Optional[Any] = None,
    ) -> Answer:
        params = [(key, _param(value)) for key, value in (query or {}).items() if value is not None]
        url = self.base_url + path + (f"?{urllib.parse.urlencode(params)}" if params else "")
        headers = {"Accept": "application/json", "User-Agent": f"hermesagg-python/{__version__}"}
        if self.api_key:
            headers["x-api-key"] = self.api_key
        data = None
        if json_body is not None:
            headers["Content-Type"] = "application/json"
            data = json.dumps(json_body).encode("utf-8")
        request = urllib.request.Request(url, data=data, headers=headers, method=method)

        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                status, raw = response.status, response.read()
        except urllib.error.HTTPError as error:
            raw = error.read()
            body = _json(raw)
            details = body.get("error") if isinstance(body, dict) and isinstance(body.get("error"), dict) else {}
            retry_after = None
            if error.code == 429:
                for header in ("Retry-After", "RateLimit-Reset"):
                    try:
                        value = float(error.headers.get(header, ""))
                    except ValueError:
                        continue
                    if value > 0:
                        retry_after = value
                        break
            raise HermesError(
                error.code,
                str(details.get("code") or f"http_{error.code}"),
                str(details.get("message") or f"Hermes answered {error.code}."),
                retry_after,
            ) from None
        except (socket.timeout, TimeoutError):
            raise HermesError(0, "timeout", f"Hermes didn't answer within {self.timeout:g} seconds.") from None
        except urllib.error.URLError as error:
            if isinstance(error.reason, (socket.timeout, TimeoutError)):
                raise HermesError(0, "timeout", f"Hermes didn't answer within {self.timeout:g} seconds.") from None
            raise HermesError(0, "network", f"Couldn't reach Hermes: {error.reason}") from None

        body = _json(raw)
        if not isinstance(body, dict) or "data" not in body:
            raise HermesError(status, "bad_response", "Hermes sent an answer this client cannot read.")
        return body


def _param(value: Any) -> str:
    if value is True:
        return "true"
    if value is False:
        return "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def _json(raw: bytes) -> Any:
    try:
        return json.loads(raw.decode("utf-8"))
    except (ValueError, UnicodeDecodeError):
        # not JSON: a proxy's error page, or the API waking up
        return None


def verify_webhook(
    raw_body: Union[str, bytes],
    signature_header: Optional[str],
    secret: str,
    tolerance_seconds: int = 300,
    now: Optional[float] = None,
) -> Dict[str, Any]:
    """Check a webhook post came from Hermes and is fresh, then read it.

    Pass the body exactly as it arrived (the raw bytes or string, before any JSON parsing), the Hermes-Signature
    header and the webhook's secret. Raises HermesError with code bad_signature or stale_signature when it doesn't
    check out.

        event = verify_webhook(request.get_data(), request.headers.get("Hermes-Signature"), secret)
    """
    body = raw_body.encode("utf-8") if isinstance(raw_body, str) else bytes(raw_body)
    parts: Dict[str, str] = {}
    for part in str(signature_header or "").split(","):
        pair = part.strip().split("=")
        if len(pair) == 2:
            parts[pair[0]] = pair[1]
    try:
        timestamp = int(parts.get("t", ""))
    except ValueError:
        timestamp = None
    given = parts.get("v1", "")
    if timestamp is None or len(given) != 64 or any(c not in "0123456789abcdef" for c in given):
        raise HermesError(0, "bad_signature", "No Hermes signature on this post.")
    if abs(int(time.time() if now is None else now) - timestamp) > tolerance_seconds:
        raise HermesError(0, "stale_signature", "This post was signed too long ago.")
    expected = hmac.new(secret.encode("utf-8"), f"{timestamp}.".encode("utf-8") + body, hashlib.sha256).hexdigest()
    # compare_digest takes the same time wherever a forged signature first differs
    if not hmac.compare_digest(expected, given):
        raise HermesError(0, "bad_signature", "This post's signature doesn't match the secret.")
    return json.loads(body.decode("utf-8"))
