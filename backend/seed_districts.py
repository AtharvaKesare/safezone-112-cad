from django.contrib.auth.models import User
from api.models import District, PoliceOfficer, SafetyZone, SOSAlert

# 1. Seed Districts
districts_data = [
    {
        "code": "NSK",
        "name": "Nashik City Police Commissionerate",
        "state": "Maharashtra",
        "center_latitude": 19.9975,
        "center_longitude": 73.7898,
        "radius_km": 35.0
    },
    {
        "code": "PUN",
        "name": "Pimpri-Chinchwad & Pune District HQ",
        "state": "Maharashtra",
        "center_latitude": 18.6298,
        "center_longitude": 73.7997,
        "radius_km": 40.0
    },
    {
        "code": "MUM",
        "name": "Mumbai Metropolitan Police Zone",
        "state": "Maharashtra",
        "center_latitude": 19.0760,
        "center_longitude": 72.8777,
        "radius_km": 45.0
    },
    {
        "code": "STATE_HQ",
        "name": "Maharashtra State Police Headquarters (Super Admin)",
        "state": "Maharashtra",
        "center_latitude": 18.9220,
        "center_longitude": 72.8347,
        "radius_km": 500.0
    }
]

district_objs = {}
for d in districts_data:
    obj, _ = District.objects.update_or_create(code=d['code'], defaults=d)
    district_objs[d['code']] = obj
    print(f"Loaded District: {obj.name} ({obj.code})")

# 2. Seed Police Officer Accounts with specific Badge Codes
officers_data = [
    {
        "username": "officer_nashik",
        "badge_id": "MH-NSK-101",
        "password": "police123",
        "first_name": "Inspector Sachin",
        "last_name": "Gaikwad",
        "rank": "Senior Police Inspector",
        "station_name": "Nashik Central Control Room",
        "district": district_objs["NSK"],
        "is_state_admin": False
    },
    {
        "username": "officer_pune",
        "badge_id": "MH-PUN-201",
        "password": "police123",
        "first_name": "Sub-Inspector Vikram",
        "last_name": "Deshmukh",
        "rank": "Duty Officer / Dispatcher",
        "station_name": "Pimpri Chinchwad Control Room",
        "district": district_objs["PUN"],
        "is_state_admin": False
    },
    {
        "username": "admin_state_hq",
        "badge_id": "MH-STATE-HQ",
        "password": "admin123",
        "first_name": "DG Shrikant",
        "last_name": "Jadhav",
        "rank": "Director General of Police",
        "station_name": "Maharashtra State Police Headquarters",
        "district": district_objs["STATE_HQ"],
        "is_state_admin": True
    }
]

for o in officers_data:
    user = User.objects.filter(username=o['username']).first()
    if not user:
        user = User.objects.create_user(
            username=o['username'],
            password=o['password'],
            first_name=o['first_name'],
            last_name=o['last_name']
        )
    else:
        user.set_password(o['password'])
        user.first_name = o['first_name']
        user.last_name = o['last_name']
        user.save()

    PoliceOfficer.objects.update_or_create(
        user=user,
        defaults={
            "badge_id": o['badge_id'],
            "rank": o['rank'],
            "station_name": o['station_name'],
            "district": o['district'],
            "is_state_admin": o['is_state_admin']
        }
    )
    print(f"Officer Ready: {o['first_name']} {o['last_name']} -> Badge [{o['badge_id']}]")

# 3. Seed Safety Zones linked to proper districts
SafetyZone.objects.all().delete()

# Nashik Zones
SafetyZone.objects.create(
    district=district_objs["NSK"],
    area_name="College Road & Canada Corner",
    latitude=20.0050,
    longitude=73.7650,
    safety_level="SAFE",
    incident_count=1,
    description="Active commercial hub, regular night police mobile van patrolling."
)
SafetyZone.objects.create(
    district=district_objs["NSK"],
    area_name="Panchavati Transit Circle",
    latitude=20.0120,
    longitude=73.7920,
    safety_level="MODERATE",
    incident_count=3,
    description="High evening transit density; monitor post 10 PM."
)
SafetyZone.objects.create(
    district=district_objs["NSK"],
    area_name="Satpur Industrial Outskirts Road",
    latitude=19.9880,
    longitude=73.7310,
    safety_level="UNSAFE",
    incident_count=8,
    description="Dimly lit road with sparse transport availability at late hours."
)

# Pune Zones
SafetyZone.objects.create(
    district=district_objs["PUN"],
    area_name="Pimpri Chinchwad College Corridor",
    latitude=18.6298,
    longitude=73.7997,
    safety_level="SAFE",
    incident_count=1,
    description="Well-illuminated campus corridor with dedicated security gates."
)
SafetyZone.objects.create(
    district=district_objs["PUN"],
    area_name="Old Pune-Mumbai Highway Flyover Link",
    latitude=18.6225,
    longitude=73.8050,
    safety_level="MODERATE",
    incident_count=5,
    description="Under-flyover section with reduced visibility."
)
SafetyZone.objects.create(
    district=district_objs["PUN"],
    area_name="MIDC Chakan Industrial Link Road",
    latitude=18.6410,
    longitude=73.8150,
    safety_level="UNSAFE",
    incident_count=12,
    description="Isolated logistics belt with infrequent night patrols."
)

# 4. Seed initial mock alerts for both cities
SOSAlert.objects.all().delete()

# Nashik SOS Alert
SOSAlert.objects.create(
    district=district_objs["NSK"],
    user_name="Anjali Deshmukh",
    phone_number="+91 94222 11001",
    latitude=20.0075,
    longitude=73.7680,
    trigger_method="Emergency Shake Gesture (Triple Violent Jerk)",
    status="PENDING",
    notes="Awaiting officer verification call."
)

# Pune SOS Alert
SOSAlert.objects.create(
    district=district_objs["PUN"],
    user_name="Pooja Sharma",
    phone_number="+91 98765 43210",
    latitude=18.6285,
    longitude=73.8012,
    trigger_method="Manual SOS Button",
    status="PENDING",
    notes="Reported near DPU Campus perimeter."
)

print("District-aware security and officers seeded successfully!")
