"""
ASGI config for safezone_core project.

Serves both standard Django HTTP/REST requests and real-time Channels WebSockets
(`ws/cad/`) through a single Daphne ASGI server (lightweight on 512 MB cloud tiers).
"""

import os

from django.core.asgi import get_asgi_application

os.environ.setdefault("DJANGO_SETTINGS_MODULE", "safezone_core.settings")

django_asgi_app = get_asgi_application()

from channels.routing import ProtocolTypeRouter, URLRouter  # noqa: E402
from api.routing import websocket_urlpatterns  # noqa: E402

application = ProtocolTypeRouter({
    "http": django_asgi_app,
    "websocket": URLRouter(websocket_urlpatterns),
})
