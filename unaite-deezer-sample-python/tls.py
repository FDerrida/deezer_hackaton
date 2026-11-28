"""TLS settings shared by every outbound HTTPS call.

On some Windows machines Python's OpenSSL 1.1.1 builds a certificate chain through an expired
root left in the Windows certificate store, and rejects valid sites (oauth.deezer.com uses a
Let's Encrypt chain that triggers this) with "certificate has expired". Verifying against
certifi's up-to-date CA bundle avoids that. Verification itself is never disabled.
"""
import ssl
from functools import lru_cache
from urllib.request import HTTPSHandler


@lru_cache(maxsize=1)
def context():
    try:
        import certifi
        return ssl.create_default_context(cafile=certifi.where())
    except ImportError:  # Fall back to the system store.
        return ssl.create_default_context()


def https_handler():
    return HTTPSHandler(context=context())
