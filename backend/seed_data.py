from django.contrib.auth.models import User
from api.models import SafetyZone, SOSAlert

# Create superuser
if not User.objects.filter(username='admin').exists():
    User.objects.create_superuser('admin', 'admin@safezone.com', 'admin123')
    print("Superuser created: admin / admin123")

# Seed sample Safety Zones (Pune / PCMC area coordinates near DPU campus)
zones = [
    {
        "area_name": "Pimpri Chinchwad College Zone",
        "latitude": 18.6298,
        "longitude": 73.7997,
        "safety_level": "SAFE",
        "incident_count": 1,
        "description": "Well-lit university and commercial corridor with active patrolling."
    },
    {
        "area_name": "Old Pune-Mumbai Highway Transit Junction",
        "latitude": 18.6225,
        "longitude": 73.8050,
        "safety_level": "MODERATE",
        "incident_count": 4,
        "description": "Busy transit hub; moderate crowding after 9:30 PM."
    },
    {
        "area_name": "Industrial MIDC Isolated Link Road",
        "latitude": 18.6410,
        "longitude": 73.8150,
        "safety_level": "UNSAFE",
        "incident_count": 11,
        "description": "Low streetlight coverage and sparse pedestrian traffic at night."
    }
]

for z in zones:
    if not SafetyZone.objects.filter(area_name=z['area_name']).exists():
        SafetyZone.objects.create(**z)
        print(f"Created Zone: {z['area_name']}")

# Seed a sample SOS alert
if not SOSAlert.objects.exists():
    SOSAlert.objects.create(
        user_name="Pooja Sharma",
        latitude=18.6285,
        longitude=73.8012,
        status="PENDING",
        audio_note="clip_sample_evidence.wav"
    )
    print("Created mock active SOS alert")
