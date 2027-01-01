"""
Automatic Guardian SOS Notifier (SMS via Twilio + Expo Push).

Runs automatically whenever a citizen triggers POST /api/sos/:
- Finds all registered EmergencyContact entries matching the citizen's phone number.
- If Twilio env vars are configured (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, TWILIO_FROM_NUMBER),
  dispatches real carrier SMS with the exact live GPS & Google Maps link to every guardian.
- Also dispatches Expo Push notifications to any guardian phone that has the SafeZone app installed.
- Returns a transparent dispatch summary so the mobile app knows whether server SMS was already
  delivered or whether to prompt the native SMS/WhatsApp composer fallback.

No secrets are hardcoded; all credentials come exclusively from environment variables.
"""

import base64
import json
import os
import sys
import urllib.parse
import urllib.request

from .push_notifications import send_citizen_push
from .telephony import normalize_phone_e164


def _twilio_sms_ready() -> bool:
    return all(
        os.environ.get(k, "").strip()
        for k in ("TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_FROM_NUMBER")
    )


def get_guardian_sms_status() -> dict:
    ready = _twilio_sms_ready()
    return {
        "sms_configured": ready,
        "provider": "twilio" if ready else None,
        "mode": "twilio_sms" if ready else "client_sms_fallback",
    }


def _send_twilio_sms(to_phone_e164: str, body_text: str) -> dict:
    sid = os.environ["TWILIO_ACCOUNT_SID"].strip()
    token = os.environ["TWILIO_AUTH_TOKEN"].strip()
    from_num = os.environ["TWILIO_FROM_NUMBER"].strip()

    payload = urllib.parse.urlencode({
        "To": to_phone_e164,
        "From": from_num,
        "Body": body_text,
    }).encode("utf-8")
    url = f"https://api.twilio.com/2010-04-01/Accounts/{urllib.parse.quote(sid)}/Messages.json"
    auth = base64.b64encode(f"{sid}:{token}".encode("utf-8")).decode("ascii")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={
            "Authorization": f"Basic {auth}",
            "Content-Type": "application/x-www-form-urlencoded",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=12) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    return {
        "ok": True,
        "sid": data.get("sid"),
        "status": data.get("status", "queued"),
    }


def notify_guardians_for_alert(alert, guardians) -> dict:
    """
    Notify every registered guardian of an incoming SOS alert.
    Returns structured delivery summary without ever failing SOS creation.
    """
    guardian_list = list(guardians)
    if not guardian_list:
        return {
            "total_guardians": 0,
            "sms_mode": "twilio_sms" if _twilio_sms_ready() else "client_sms_fallback",
            "sms_sent": 0,
            "sms_failed": 0,
            "push_dispatched": 0,
            "recipients": [],
        }

    lat = float(alert.latitude)
    lng = float(alert.longitude)
    maps_url = f"https://maps.google.com/?q={lat:.5f},{lng:.5f}"
    district_label = alert.district.name if alert.district else "Maharashtra Police 112 CAD"
    sms_body = (
        f"EMERGENCY SOS ALERT from {alert.user_name} ({alert.phone_number})!\n"
        f"Trigger: {alert.trigger_method}\n"
        f"Live GPS: {lat:.5f}, {lng:.5f}\n"
        f"Map: {maps_url}\n"
        f"Routed to: {district_label}."
    )

    sms_ready = _twilio_sms_ready()
    is_test = "test" in sys.argv
    sms_sent = 0
    sms_failed = 0
    push_dispatched = 0
    recipients = []

    for g in guardian_list:
        e164 = normalize_phone_e164(g.phone_number)
        entry = {
            "name": g.name,
            "phone_number": g.phone_number,
            "relationship": g.relationship or "Guardian",
            "sms_status": "fallback_required",
        }

        if sms_ready and not is_test and e164:
            try:
                res = _send_twilio_sms(e164, sms_body)
                entry["sms_status"] = res.get("status", "queued")
                entry["message_sid"] = res.get("sid")
                sms_sent += 1
            except Exception as exc:
                entry["sms_status"] = "failed"
                entry["error"] = str(exc)[:180]
                sms_failed += 1
        elif sms_ready and is_test:
            entry["sms_status"] = "skipped_in_test"

        try:
            send_citizen_push(
                g.phone_number,
                f"EMERGENCY SOS: {alert.user_name}",
                f"Live GPS {lat:.4f}, {lng:.4f} routed to {district_label}. Tap for map.",
                data={
                    "type": "GUARDIAN_SOS",
                    "alert_id": alert.id,
                    "latitude": lat,
                    "longitude": lng,
                    "maps_url": maps_url,
                    "citizen_name": alert.user_name,
                    "citizen_phone": alert.phone_number,
                },
            )
            push_dispatched += 1
        except Exception:
            pass

        recipients.append(entry)

    return {
        "total_guardians": len(guardian_list),
        "sms_mode": "twilio_sms" if sms_ready else "client_sms_fallback",
        "sms_sent": sms_sent,
        "sms_failed": sms_failed,
        "push_dispatched": push_dispatched,
        "maps_url": maps_url,
        "recipients": recipients,
    }
