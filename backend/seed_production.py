"""
Idempotent production seed script for SafeZone 112 CAD.
Safe to run on every deploy:
- Creates/updates all 12 Maharashtra Districts (never deletes existing data).
- Ensures the 4 core demo officer accounts exist without overwriting existing passwords.
- Ensures realistic Safety Zones exist across Maharashtra (including Pune / Tathawade).
- Seeds initial demo SOS alerts ONLY when the SOSAlert table is completely empty,
  so live citizen alerts, FIRs, and enrolled officer faces are never touched on redeploy.
"""
import os
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safezone_core.settings')
django.setup()

from django.contrib.auth.models import User
from api.models import District, PoliceOfficer, SafetyZone, SOSAlert, DispatchAuditLog

DISTRICTS = [
    ('PUN', 'Pune & Pimpri-Chinchwad Commissionerate', 18.5204, 73.8567, 45.0),
    ('MUM', 'Mumbai City & Suburban Commissionerate', 18.9220, 72.8347, 45.0),
    ('THN', 'Thane & Navi Mumbai Police Commissionerate', 19.2183, 72.9781, 35.0),
    ('NSK', 'Nashik City & Rural Police Commissionerate', 19.9975, 73.7898, 35.0),
    ('NGP', 'Nagpur City Police Commissionerate', 21.1458, 79.0882, 35.0),
    ('CSN', 'Chhatrapati Sambhajinagar (Aurangabad) Police', 19.8762, 75.3433, 35.0),
    ('SOL', 'Solapur City & District Police', 17.6599, 75.9064, 35.0),
    ('KOL', 'Kolhapur District Police', 16.7050, 74.2433, 35.0),
    ('AMR', 'Amravati City & District Police', 20.9320, 77.7523, 35.0),
    ('NAN', 'Nanded Range Police', 19.1383, 77.3210, 35.0),
    ('SAT', 'Satara District Police', 17.6805, 74.0183, 35.0),
    ('STATE_HQ', 'Maharashtra State Police Operations HQ (Super Admin)', 18.9220, 72.8347, 500.0),
]

DEMO_OFFICERS = [
    {
        'username': 'atharva_kesare',
        'badge_id': 'MH-PUN-019',
        'password': os.environ.get('DEMO_OFFICER_PASSWORD', 'police123'),
        'first_name': 'Atharva',
        'last_name': 'Kesare',
        'rank': 'Police Inspector & CAD Dispatch Lead',
        'station_name': 'Pimpri-Chinchwad CAD Control Desk',
        'district_code': 'PUN',
        'is_state_admin': False,
        'phone_number': '+91 98200 49490',
        'employee_code': 'MH-POL-01901',
    },
    {
        'username': 'officer_pune',
        'badge_id': 'MH-PUN-201',
        'password': os.environ.get('DEMO_OFFICER_PASSWORD', 'police123'),
        'first_name': 'Vikram',
        'last_name': 'Deshmukh',
        'rank': 'Assistant Police Inspector (API)',
        'station_name': 'Pimpri-Chinchwad CAD Dispatch Desk',
        'district_code': 'PUN',
        'is_state_admin': False,
        'phone_number': '+91 20 2742 0000',
        'employee_code': 'MH-POL-55219',
    },
    {
        'username': 'officer_nashik',
        'badge_id': 'MH-NSK-101',
        'password': os.environ.get('DEMO_OFFICER_PASSWORD', 'police123'),
        'first_name': 'Sachin',
        'last_name': 'Gaikwad',
        'rank': 'Senior Police Inspector (PI)',
        'station_name': 'Nashik City Central Police Station',
        'district_code': 'NSK',
        'is_state_admin': False,
        'phone_number': '+91 20 2742 0000',
        'employee_code': 'MH-POL-44120',
    },
    {
        'username': 'admin_state_hq',
        'badge_id': 'MH-STATE-HQ',
        'password': os.environ.get('DEMO_ADMIN_PASSWORD', 'admin123'),
        'first_name': 'Shrikant',
        'last_name': 'Jadhav',
        'rank': 'Director General of Police (DGP)',
        'station_name': 'Maharashtra Police State Operations Center',
        'district_code': 'STATE_HQ',
        'is_state_admin': True,
        'phone_number': '+91 20 2742 0000',
        'employee_code': 'MH-POL-00001',
    },
]

ZONES = [
    # Pune / PCMC / Tathawade
    ('PUN', 'Tathawade Chowk & DPU Campus Corridor', 18.6195, 73.7490, 400, 'SAFE', 0, 'Well-lit campus corridor with active security and CCTV.'),
    ('PUN', 'Akurdi Station & College Link', 18.6465, 73.7610, 500, 'SAFE', 1, 'Busy student transit corridor with 24/7 police outpost.'),
    ('PUN', 'Bhumkar Chowk & Wakad Highway Junction', 18.5995, 73.7540, 600, 'MODERATE', 4, 'Heavy highway traffic underpass; exercise caution late at night.'),
    ('PUN', 'Hinjawadi IT Park Phase 1 Corridor', 18.5912, 73.7380, 800, 'SAFE', 2, 'High-security IT corridor with regular patrolling.'),
    ('PUN', 'Punawale Under-Construction Stretch', 18.6250, 73.7350, 500, 'UNSAFE', 7, 'Dimly lit road with ongoing construction and sparse surveillance.'),
    # Mumbai
    ('MUM', 'Marine Drive & Nariman Point', 18.9322, 72.8223, 450, 'SAFE', 0, 'High-visibility promenade with continuous mobile patrol monitoring.'),
    ('MUM', 'Bandra Kurla Complex (BKC)', 19.0657, 72.8687, 500, 'SAFE', 1, 'Corporate security zone with perimeter surveillance.'),
    ('MUM', 'Dadar Central Transit Hub', 19.0178, 72.8478, 450, 'MODERATE', 4, 'Heavy commuter rush; monitor late evening congestion.'),
    ('MUM', 'Kurla-Ghatkopar Industrial Link', 19.0790, 72.8920, 450, 'UNSAFE', 9, 'Poorly lit warehousing stretch with sparse night transit.'),
    # Nashik
    ('NSK', 'College Road & Canada Corner', 20.0050, 73.7650, 450, 'SAFE', 1, 'Active commercial hub with regular night van patrols.'),
    ('NSK', 'Panchavati Transit Circle', 20.0120, 73.7920, 450, 'MODERATE', 3, 'High evening transit density; monitor post 10 PM.'),
    ('NSK', 'Satpur Industrial Outskirts Road', 19.9880, 73.7310, 450, 'UNSAFE', 8, 'Dimly lit road with sparse late-night transport.'),
    # Thane
    ('THN', 'Viviana Mall & Eastern Express Corridor', 19.2090, 72.9720, 400, 'SAFE', 1, 'Well-lit retail corridor with women safety booths.'),
    ('THN', 'Ghodbunder Road Isolated Flyover Spur', 19.2780, 72.9540, 400, 'UNSAFE', 8, 'Highway section with reduced night visibility.'),
    # Nagpur
    ('NGP', 'Sitabuldi Metro Interchange Plaza', 21.1460, 79.0830, 400, 'SAFE', 1, '24/7 lit central junction with permanent beat chowky.'),
    ('NGP', 'MIHAN SEZ Connector Road', 21.0520, 79.0430, 450, 'UNSAFE', 6, 'Long unlit highway stretch on tech campus outskirts.'),
    # CSN
    ('CSN', 'Kranti Chowk Police Beat Precinct', 19.8730, 75.3280, 400, 'SAFE', 1, 'Central intersection with round-the-clock police deployment.'),
    ('CSN', 'Waluj MIDC Outskirts Link', 19.8450, 75.2410, 450, 'UNSAFE', 7, 'Dimly lit industrial lane with sparse night traffic.'),
    # Kolhapur
    ('KOL', 'Mahalaxmi Temple Security Corridor', 16.6945, 74.2230, 400, 'SAFE', 1, '24/7 CCTV surveillance and active police outpost.'),
    ('KOL', 'Shiroli Industrial Outskirts Road', 16.7520, 74.2830, 450, 'UNSAFE', 7, 'Isolated logistics corridor post 10 PM.'),
    # Solapur, Satara, Amravati, Nanded
    ('SOL', 'Siddheshwar Temple Promenade', 17.6680, 75.9040, 400, 'SAFE', 1, 'Heritage zone with continuous municipal lighting.'),
    ('SOL', 'Hotgi Road Outskirts Crossing', 17.6250, 75.9320, 450, 'UNSAFE', 8, 'Uninhabited road segment with missing street lights.'),
    ('SAT', 'Powai Naka Central Chowk', 17.6840, 74.0080, 400, 'SAFE', 1, 'District hub with 24/7 police presence.'),
    ('SAT', 'MIDC Satara Industrial Road', 17.6620, 74.0380, 450, 'UNSAFE', 6, 'Isolated industrial lane prone to dark spots post 9 PM.'),
    ('AMR', 'Rajkamal Square Central Hub', 20.9350, 77.7560, 400, 'SAFE', 1, 'Well-monitored city square with CCTV grid.'),
    ('NAN', 'Hazur Sahib Gurudwara Corridor', 19.1520, 77.3180, 400, 'SAFE', 0, 'High-security boulevard with active patrols.'),
]

STARTER_ALERTS = [
    ('PUN', 'Sneha Gavandi', '+91 99237 86789', 18.6186, 73.7481, 'Emergency Shake Gesture (Triple Violent Jerk)', 'PENDING', 'Distress beacon near Tathawade campus corridor.'),
    ('MUM', 'Pooja Singhania', '+91 98200 12345', 19.0680, 72.8690, 'Emergency Shake Gesture (Triple Violent Jerk)', 'PENDING', 'Distress signal near BKC G-Block commercial complex.'),
    ('NSK', 'Anjali Deshmukh', '+91 94222 11001', 20.0075, 73.7680, 'Manual SOS Button', 'PENDING', 'Awaiting officer verification call near College Road.'),
    ('NGP', 'Tanvi Deshmukh', '+91 97654 33221', 21.1430, 79.0790, 'Emergency Shake Gesture (Triple Violent Jerk)', 'PENDING', 'Distress beacon near Sitabuldi main market entrance.'),
    ('KOL', 'Ananya Patil', '+91 98221 44556', 16.6980, 74.2280, 'Manual SOS Button', 'PENDING', 'Citizen triggered SOS near Rankala Lake approach road.'),
]


def run():
    dist_map = {}
    for code, name, lat, lng, radius in DISTRICTS:
        obj, _ = District.objects.get_or_create(
            code=code,
            defaults={
                'name': name,
                'state': 'Maharashtra',
                'center_latitude': lat,
                'center_longitude': lng,
                'radius_km': radius,
            },
        )
        dist_map[code] = obj
    print(f'[seed] Districts ready: {District.objects.count()}')

    for o in DEMO_OFFICERS:
        user, created = User.objects.get_or_create(
            username=o['username'],
            defaults={
                'first_name': o['first_name'],
                'last_name': o['last_name'],
            },
        )
        if created:
            user.set_password(o['password'])
            user.save()

        PoliceOfficer.objects.get_or_create(
            badge_id=o['badge_id'],
            defaults={
                'user': user,
                'rank': o['rank'],
                'station_name': o['station_name'],
                'district': dist_map.get(o['district_code']),
                'is_state_admin': o['is_state_admin'],
                'phone_number': o['phone_number'],
                'employee_code': o['employee_code'],
            },
        )
    print(f'[seed] Officers ready: {PoliceOfficer.objects.count()}')

    for code, area_name, lat, lng, radius_m, level, inc_count, desc in ZONES:
        SafetyZone.objects.get_or_create(
            area_name=area_name,
            defaults={
                'district': dist_map.get(code),
                'latitude': lat,
                'longitude': lng,
                'radius_meters': radius_m,
                'safety_level': level,
                'incident_count': inc_count,
                'description': desc,
            },
        )
    print(f'[seed] SafetyZones ready: {SafetyZone.objects.count()}')

    if SOSAlert.objects.count() == 0:
        for code, uname, phone, lat, lng, trigger, status_val, notes in STARTER_ALERTS:
            dist = dist_map.get(code)
            alert = SOSAlert.objects.create(
                district=dist,
                user_name=uname,
                phone_number=phone,
                latitude=lat,
                longitude=lng,
                trigger_method=trigger,
                status=status_val,
                notes=notes,
            )
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                action_type='EMERGENCY_INGESTION',
                officer_badge='SYSTEM',
                officer_name='Autonomous CAD Engine',
                officer_station='Emergency 112 Ingestion Gateway',
                remarks=f'Distress beacon ingested from ({lat:.4f}, {lng:.4f}) routed to {dist.name if dist else "Unassigned"}.',
            )
        print(f'[seed] Seeded {len(STARTER_ALERTS)} starter SOS alerts.')
    else:
        print(f'[seed] Existing SOS alerts preserved: {SOSAlert.objects.count()}')


if __name__ == '__main__':
    run()
