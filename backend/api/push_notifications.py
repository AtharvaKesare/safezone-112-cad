"""
Expo Push Notification sender for SafeZone citizen mobile alerts.

Uses Expo's Push HTTP API (https://exp.host/--/api/v2/push/send) with stdlib urllib
so zero extra packages or server RAM are needed. Dispatches asynchronously in a
background thread so API requests are never blocked by push network latency.
"""

import json
import logging
import os
import sys
import threading
import urllib.request

logger = logging.getLogger(__name__)

EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send"


def _digits_tail10(phone_str):
    digits = "".join(c for c in str(phone_str or "") if c.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def is_valid_expo_token(token: str) -> bool:
    t = str(token or "").strip()
    return (
        (t.startswith("ExponentPushToken[") or t.startswith("ExpoPushToken["))
        and t.endswith("]")
        and len(t) > 22
    )


def _push_enabled() -> bool:
    env_flag = os.environ.get("PUSH_NOTIFICATIONS_ENABLED")
    if env_flag is not None:
        return env_flag.strip().lower() in ("1", "true", "yes", "on")
    if "test" in sys.argv:
        return False
    return True


def _post_messages(messages):
    if not messages:
        return
    try:
        payload = json.dumps(messages).encode("utf-8")
        req = urllib.request.Request(
            EXPO_PUSH_URL,
            data=payload,
            headers={
                "Content-Type": "application/json",
                "Accept": "application/json",
                "Accept-Encoding": "gzip, deflate",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=8) as resp:
            resp.read()
    except Exception as exc:
        logger.warning("Expo push dispatch failed: %s", exc)


def send_citizen_push(phone_number: str, title: str, body: str, data: dict = None, priority: str = "high"):
    """
    Look up registered Expo push token(s) for a citizen phone number and send a
    non-blocking high-priority notification (wakes locked/backgrounded Android phones).
    """
    if not _push_enabled():
        return 0

    tail = _digits_tail10(phone_number)
    if len(tail) < 7:
        return 0

    from .models import DevicePushToken

    tokens = list(
        DevicePushToken.objects.filter(phone_tail10=tail).values_list("expo_push_token", flat=True)
    )
    valid_tokens = [t for t in dict.fromkeys(tokens) if is_valid_expo_token(t)]
    if not valid_tokens:
        return 0

    messages = [
        {
            "to": tok,
            "sound": "default",
            "title": str(title),
            "body": str(body),
            "priority": priority,
            "channelId": "safezone-emergency",
            "data": data or {},
        }
        for tok in valid_tokens
    ]
    threading.Thread(target=_post_messages, args=(messages,), daemon=True).start()
    return len(messages)
