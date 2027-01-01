import json
from urllib.parse import parse_qs
from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from .models import PoliceOfficer

_SIGNER = TimestampSigner(salt="safezone-officer-cad-auth")


@database_sync_to_async
def _resolve_officer_from_token(token: str):
    if not token:
        return None
    try:
        raw_id = _SIGNER.unsign(token, max_age=60 * 60 * 24 * 7)
        return PoliceOfficer.objects.select_related("district").filter(pk=int(raw_id)).first()
    except (BadSignature, SignatureExpired, ValueError, TypeError):
        return None


class CADUpdatesConsumer(AsyncWebsocketConsumer):
    """
    Real-time WebSocket stream for authenticated Maharashtra Police 112 CAD stations.
    Enforces strict multi-tenant group isolation:
      - Precinct officers join ONLY `cad_district_<CODE>`.
      - State HQ Super Admins join `cad_all`.
    """

    async def connect(self):
        qs = parse_qs(self.scope.get("query_string", b"").decode("utf-8"))
        token = (qs.get("token") or [""])[0].strip()
        officer = await _resolve_officer_from_token(token)
        if not officer:
            await self.close(code=4401)
            return

        self.groups_joined = []
        if officer.is_state_admin:
            grp = "cad_all"
        elif officer.district_id and officer.district:
            grp = f"cad_district_{officer.district.code.upper()}"
        else:
            await self.close(code=4403)
            return

        await self.channel_layer.group_add(grp, self.channel_name)
        self.groups_joined.append(grp)
        await self.accept()
        await self.send(text_data=json.dumps({
            "type": "connected",
            "scope": "ALL" if officer.is_state_admin else officer.district.code.upper(),
            "badge_id": officer.badge_id,
        }))

    async def disconnect(self, close_code):
        for grp in getattr(self, "groups_joined", []):
            await self.channel_layer.group_discard(grp, self.channel_name)

    async def receive(self, text_data=None, bytes_data=None):
        if text_data == "ping":
            await self.send(text_data=json.dumps({"type": "pong"}))

    async def cad_event(self, event):
        await self.send(text_data=json.dumps(event.get("payload", {})))
