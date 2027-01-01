"""Helper to broadcast real-time SOS events to isolated district WebSocket groups."""

import logging
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

logger = logging.getLogger(__name__)


def broadcast_alert_event(event_type: str, alert):
    """Push an event payload to `cad_all` (State HQ) and `cad_district_<CODE>` only."""
    try:
        channel_layer = get_channel_layer()
        if channel_layer is None:
            return
        dist_code = alert.district.code.upper() if getattr(alert, "district_id", None) and alert.district else ""
        payload = {
            "type": event_type,
            "alert_id": alert.id,
            "status": alert.status,
            "district_code": dist_code,
            "officer_badge": alert.officer_badge or "",
            "strobe_active": bool(alert.strobe_active),
        }
        send_group = async_to_sync(channel_layer.group_send)
        send_group("cad_all", {"type": "cad_event", "payload": payload})
        if dist_code:
            send_group(f"cad_district_{dist_code}", {"type": "cad_event", "payload": payload})
    except Exception as exc:
        logger.debug("WebSocket broadcast skipped: %s", exc)
