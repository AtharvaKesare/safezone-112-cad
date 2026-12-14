import os, django
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safezone_core.settings')
django.setup()

from api.models import District, PoliceOfficer, OfficerFaceProfile, SafetyZone

nsk = District.objects.filter(code='NSK').first()
pun = District.objects.filter(code='PUN').first()

officers = [
    {
        'badge_id': 'MH-NSK-101',
        'full_name': 'Inspector Sachin Gaikwad',
        'rank': 'Central Control Room Lead',
        'station_name': 'Nashik City Central Police Station',
        'district': nsk,
        'district_code': 'NSK',
        'is_senior_officer': False,
        'face_token': 'FACE_SACHIN_GAIKWAD',
        'facial_signature': 'BIO-NSK-101-VECTOR-994',
        'photo_url': 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=150&auto=format&fit=crop&q=80'
    },
    {
        'badge_id': 'MH-PUN-201',
        'full_name': 'Sub-Inspector Vikram Deshmukh',
        'rank': 'Pimpri-Chinchwad Dispatch Lead',
        'station_name': 'Pimpri-Chinchwad CAD Dispatch Desk',
        'district': pun,
        'district_code': 'PUN',
        'is_senior_officer': False,
        'face_token': 'FACE_VIKRAM_DESHMUKH',
        'facial_signature': 'BIO-PUN-201-VECTOR-996',
        'photo_url': 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?w=150&auto=format&fit=crop&q=80'
    },
    {
        'badge_id': 'MH-STATE-HQ',
        'full_name': 'DGP Shrikant Jadhav',
        'rank': 'Director General of Police',
        'station_name': 'Maharashtra State Police Headquarters',
        'district': None,
        'district_code': 'STATE_HQ',
        'is_senior_officer': True,
        'face_token': 'FACE_SHRIKANT_JADHAV',
        'facial_signature': 'BIO-STATE-HQ-VECTOR-999',
        'photo_url': 'https://images.unsplash.com/photo-1472099645785-5658abf4ff4e?w=150&auto=format&fit=crop&q=80'
    }
]

for o in officers:
    po = PoliceOfficer.objects.filter(badge_id=o['badge_id']).first()
    ofp, created = OfficerFaceProfile.objects.update_or_create(
        badge_id=o['badge_id'],
        defaults={
            'officer': po,
            'full_name': o['full_name'],
            'rank': o['rank'],
            'station_name': o['station_name'],
            'district': o['district'],
            'district_code': o['district_code'],
            'is_senior_officer': o['is_senior_officer'],
            'face_token': o['face_token'],
            'facial_signature': o['facial_signature'],
            'photo_url': o['photo_url'],
            'features_json': '{"landmarks": 128, "confidence": 0.996, "liveness": "VERIFIED_HUMAN"}'
        }
    )
    if po:
        po.photo_url = o['photo_url']
        po.save()
    print(f"Enrolled Officer: {ofp.full_name} [{ofp.badge_id}] -> {ofp.district_code}")

tathawade_zones = [
    {
        'district': pun,
        'area_name': 'Tathawade Chowk & Indira College Campus',
        'latitude': 18.6195,
        'longitude': 73.7490,
        'radius_meters': 400,
        'safety_level': 'SAFE',
        'incident_count': 0,
        'description': 'Well-lit college campus zone, active campus security guards and CCTV.'
    },
    {
        'district': pun,
        'area_name': 'D.Y. Patil College & Akurdi Station Corridor',
        'latitude': 18.6465,
        'longitude': 73.7610,
        'radius_meters': 500,
        'safety_level': 'SAFE',
        'incident_count': 1,
        'description': 'Busy student transit corridor with dedicated 24/7 police outpost.'
    },
    {
        'district': pun,
        'area_name': 'Bhumkar Chowk & Wakad Highway Junction',
        'latitude': 18.5995,
        'longitude': 73.7540,
        'radius_meters': 600,
        'safety_level': 'MODERATE',
        'incident_count': 4,
        'description': 'Heavy highway traffic underpass; exercise caution after midnight.'
    },
    {
        'district': pun,
        'area_name': 'Hinjawadi IT Park Phase 1 Transit Corridor',
        'latitude': 18.5912,
        'longitude': 73.7380,
        'radius_meters': 800,
        'safety_level': 'SAFE',
        'incident_count': 2,
        'description': 'High-security IT corridor with corporate shuttle security and regular patrolling.'
    },
    {
        'district': pun,
        'area_name': 'Punawale Under-Construction Isolated Stretch',
        'latitude': 18.6250,
        'longitude': 73.7350,
        'radius_meters': 500,
        'safety_level': 'UNSAFE',
        'incident_count': 7,
        'description': 'Dimly lit road with ongoing construction and sparse night surveillance.'
    }
]

for tz in tathawade_zones:
    z, _ = SafetyZone.objects.update_or_create(
        area_name=tz['area_name'],
        defaults=tz
    )
    print(f"Safety Zone: {z.area_name} [{z.safety_level}] in PUN")
