from django.urls import path
from .consumers import CADUpdatesConsumer

websocket_urlpatterns = [
    path("ws/cad/", CADUpdatesConsumer.as_asgi()),
]
