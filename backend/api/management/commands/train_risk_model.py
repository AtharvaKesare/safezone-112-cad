import json
from django.core.management.base import BaseCommand
from api.ml_engine import reload_risk_model


class Command(BaseCommand):
    help = "Train and evaluate SafeZone spatio-temporal risk models using Stratified 5-Fold CV."

    def handle(self, *args, **options):
        metrics = reload_risk_model()
        self.stdout.write(self.style.SUCCESS(json.dumps(metrics, indent=2)))
