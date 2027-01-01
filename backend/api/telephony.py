"""
Pluggable VoIP / PSTN 2-way calling bridge for SafeZone Police 112 CAD.

Supports:
- Twilio Programmable Voice (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER)
- Exotel Voice Connect      (EXOTEL_SID, EXOTEL_API_KEY, EXOTEL_API_TOKEN, EXOTEL_EXOPHONE, EXOTEL_SUBDOMAIN)
- Clean `tel:` fallback when no VoIP provider credentials are configured.

No secrets are ever hardcoded; all credentials come exclusively from environment variables.
"""

import base64
import json
import os
import re
import urllib.parse
import urllib.request
from xml.sax.saxutils import escape as xml_escape


def normalize_phone_e164(phone_str: str) -> str:
    raw = str(phone_str or "").strip()
    if not raw:
        return ""
    if raw.startswith("+"):
        digits = re.sub(r"[^\d]", "", raw)
        return f"+{digits}" if digits else ""
    digits = re.sub(r"[^\d]", "", raw)
    if len(digits) == 10:
        return f"+91{digits}"
    if len(digits) == 12 and digits.startswith("91"):
        return f"+{digits}"
    return f"+{digits}" if digits else ""


def _active_provider():
    pref = os.environ.get("VOIP_PROVIDER", "auto").strip().lower()
    if pref == "none":
        return None

    twilio_ready = all(
        os.environ.get(k, "").strip()
        for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER")
    )
    exotel_ready = all(
        os.environ.get(k, "").strip()
        for k in ("EXOTEL_SID", "EXOTEL_API_KEY", "EXOTEL_API_TOKEN", "EXOTEL_EXOPHONE")
    )

    if pref == "twilio":
        return "twilio" if twilio_ready else None
    if pref == "exotel":
        return "exotel" if exotel_ready else None
    # auto
    if twilio_ready:
        return "twilio"
    if exotel_ready:
        return "exotel"
    return None


def get_telephony_status() -> dict:
    provider = _active_provider()
    return {
        "voip_configured": provider is not None,
        "provider": provider,
        "mode": "voip_bridge" if provider else "tel_fallback",
        "supported_providers": ["twilio", "exotel"],
    }


def _place_twilio_bridge(officer_phone: str, citizen_phone: str) -> dict:
    sid = os.environ["TWILIO_ACCOUNT_SID"].strip()
    token = os.environ["TWILIO_AUTH_TOKEN"].strip()
    from_num = os.environ["TWILIO_FROM_NUMBER"].strip()

    twiml = (
        f"<Response>"
        f"<Say>Connecting Maharashtra Police 112 CAD emergency verification call.</Say>"
        f"<Dial callerId=\"{xml_escape(from_num)}\">{xml_escape(citizen_phone)}</Dial>"
        f"</Response>"
    )
    body = urllib.parse.urlencode({
        "To": officer_phone,
        "From": from_num,
        "Twiml": twiml,
    }).encode("utf-8")
    url = f"https://api.twilio.com/2010-04-01/Accounts/{urllib.parse.quote(sid)}/Calls.json"
    auth = base64.b64encode(f"{sid}:{token}".encode("utf-8")).decode("ascii")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Basic {auth}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return {
        "mode": "voip_bridge",
        "provider": "twilio",
        "call_sid": data.get("sid"),
        "status": data.get("status", "queued"),
        "message": f"Twilio is dialing {officer_phone} and bridging to {citizen_phone}.",
    }


def _place_exotel_bridge(officer_phone: str, citizen_phone: str) -> dict:
    sid = os.environ["EXOTEL_SID"].strip()
    api_key = os.environ["EXOTEL_API_KEY"].strip()
    api_token = os.environ["EXOTEL_API_TOKEN"].strip()
    caller_id = os.environ["EXOTEL_EXOPHONE"].strip()
    subdomain = os.environ.get("EXOTEL_SUBDOMAIN", "api.exotel.com").strip()

    body = urllib.parse.urlencode({
        "From": officer_phone,
        "To": citizen_phone,
        "CallerId": caller_id,
    }).encode("utf-8")
    url = f"https://{subdomain}/v1/Accounts/{urllib.parse.quote(sid)}/Calls/connect.json"
    auth = base64.b64encode(f"{api_key}:{api_token}".encode("utf-8")).decode("ascii")
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Authorization": f"Basic {auth}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    call_obj = data.get("Call", {}) if isinstance(data, dict) else {}
    return {
        "mode": "voip_bridge",
        "provider": "exotel",
        "call_sid": call_obj.get("Sid"),
        "status": call_obj.get("Status", "in-progress"),
        "message": f"Exotel is dialing {officer_phone} and bridging to {citizen_phone}.",
    }


def initiate_bridge_call(officer_phone_raw: str, citizen_phone_raw: str) -> dict:
    """
    Place a real 2-way bridged call if Twilio/Exotel credentials are configured.
    Otherwise return a clean `tel:` dial fallback payload without raising errors.
    """
    citizen_phone = normalize_phone_e164(citizen_phone_raw)
    officer_phone = normalize_phone_e164(officer_phone_raw)
    dial_url = f"tel:{citizen_phone}" if citizen_phone else ""
    officer_dial_url = f"tel:{officer_phone}" if officer_phone else ""

    provider = _active_provider()
    if not provider:
        return {
            "mode": "tel_fallback",
            "provider": None,
            "dial_url": dial_url,
            "officer_dial_url": officer_dial_url,
            "message": "Cloud VoIP credentials not configured. Opening device dialer fallback.",
        }

    if not citizen_phone or not officer_phone:
        return {
            "mode": "tel_fallback",
            "provider": provider,
            "dial_url": dial_url,
            "officer_dial_url": officer_dial_url,
            "error": "Both officer callback phone and citizen phone are required for VoIP bridging.",
        }

    if provider == "twilio":
        return _place_twilio_bridge(officer_phone, citizen_phone)
    return _place_exotel_bridge(officer_phone, citizen_phone)
