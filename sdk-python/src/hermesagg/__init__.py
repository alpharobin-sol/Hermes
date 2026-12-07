"""Hermes public API client: Solana yield routes with live rates, Safety Scores, market risk, swap depth, Match
rankings and signed webhooks. Read only, standard library only.

    from hermesagg import Hermes

    hermes = Hermes()
    for route in hermes.routes(token="SOL", top_rated=True)["data"]:
        print(route["name"], route["safety"]["score"], f"{route['apy'] * 100:.2f}%")

APY is today's rate, never a promise of returns.
"""

from .client import DEFAULT_BASE_URL, Hermes, HermesError, __version__, verify_webhook

__all__ = ["DEFAULT_BASE_URL", "Hermes", "HermesError", "verify_webhook", "__version__"]
