from django.contrib.auth.models import User
from api.models import District, PoliceOfficer

officers_data = [
    {
        "username": "officer_nashik",
        "badge_id": "MH-NSK-101",
        "password": "police123",
        "first_name": "Inspector Sachin",
        "last_name": "Gaikwad",
        "rank": "Senior Police Inspector",
        "station_name": "Nashik Central Control Room",
        "district_code": "NSK",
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
        "district_code": "PUN",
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
        "district_code": "STATE_HQ",
        "is_state_admin": True
    }
]

for o in officers_data:
    user, _ = User.objects.get_or_create(username=o['username'])
    user.set_password(o['password'])
    user.first_name = o['first_name']
    user.last_name = o['last_name']
    user.save()

    district = District.objects.get(code=o['district_code'])
    PoliceOfficer.objects.update_or_create(
        user=user,
        defaults={
            "badge_id": o['badge_id'],
            "rank": o['rank'],
            "station_name": o['station_name'],
            "district": district,
            "is_state_admin": o['is_state_admin']
        }
    )
    print(f"Officer Profile Configured: {o['first_name']} {o['last_name']} -> Badge [{o['badge_id']}] for {district.name}")
