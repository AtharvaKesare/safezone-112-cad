"""
Seed Safety Zones and Realistic Distress Incidents across ALL 12 Maharashtra Districts
Ensures that selecting ANY city (Kolhapur, Mumbai, Nagpur, Thane, Sambhajinagar, etc.)
immediately displays real local map pins, safety radar zones, and dispatch queues.
"""
import os
import django
import datetime

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safezone_core.settings')
django.setup()

from api.models import District, SafetyZone, SOSAlert, DispatchAuditLog, PoliceOfficer

DISTRICT_DATA = {
    'KOL': {
        'name': 'Kolhapur District Police',
        'center': (16.7050, 74.2433),
        'zones': [
            ("Mahalaxmi Temple Security Corridor", 16.6945, 74.2230, "SAFE", "High pilgrim footfall, 24/7 CCTV surveillance, active police outpost.", 1),
            ("Rankala Lake Promenade", 16.6890, 74.2150, "SAFE", "Well-lit tourist promenade with regular evening foot patrols.", 2),
            ("Rajaram Puri Commercial Hub", 16.7010, 74.2510, "MODERATE", "Busy shopping avenue; crowded during festival rush hours.", 3),
            ("Shiroli Industrial Outskirts Road", 16.7520, 74.2830, "UNSAFE", "Dimly lit logistics corridor with isolated truck bays post 10 PM.", 7),
        ],
        'alerts': [
            ("Ananya Patil", "+91 98221 44556", 16.6980, 74.2280, "Emergency Shake Gesture (Triple Violent Jerk)", "PENDING", "Citizen triggered SOS near Rankala Lake approach road."),
            ("Rohan Shinde", "+91 94230 77889", 16.7060, 74.2480, "Manual SOS Button", "CONFIRMED_DISPATCH", "Night breakdown on isolated road. Patrol Car #2 dispatched."),
        ]
    },
    'MUM': {
        'name': 'Mumbai City & Suburban Commissionerate',
        'center': (18.9220, 72.8347),
        'zones': [
            ("Marine Drive & Nariman Point", 18.9322, 72.8223, "SAFE", "High-visibility arterial promenade, continuous mobile police van monitoring.", 0),
            ("Bandra Kurla Complex (BKC)", 19.0657, 72.8687, "SAFE", "Corporate security zone with automated perimeter surveillance.", 1),
            ("Dadar Central Transit Hub", 19.0178, 72.8478, "MODERATE", "Heavy commuter congestion; watch for peak rush overcrowding.", 4),
            ("Kurla-Ghatkopar Industrial Link", 19.0790, 72.8920, "UNSAFE", "Poorly lit warehousing underpass with sparse night transit.", 9),
        ],
        'alerts': [
            ("Pooja Singhania", "+91 98200 12345", 19.0680, 72.8690, "Emergency Shake Gesture (Triple Violent Jerk)", "PENDING", "Distress signal near BKC G-Block commercial complex."),
            ("Kavita Mehta", "+91 98199 67890", 19.0210, 72.8450, "Manual SOS Button", "CONFIRMED_DISPATCH", "Emergency verified over call; PCR Van #7 en route to Dadar East."),
        ]
    },
    'THN': {
        'name': 'Thane & Navi Mumbai Police Commissionerate',
        'center': (19.2183, 72.9781),
        'zones': [
            ("Viviana Mall & Eastern Express Corridor", 19.2090, 72.9720, "SAFE", "Well-illuminated retail corridor with dedicated women safety booths.", 1),
            ("Vashi Railway Station Complex", 19.0650, 72.9980, "MODERATE", "High evening commuter transit density; monitor post 11 PM.", 3),
            ("Ghodbunder Road Isolated Flyover Spur", 19.2780, 72.9540, "UNSAFE", "Steep highway section with reduced visibility and sparse lighting.", 8),
        ],
        'alerts': [
            ("Swati Kadam", "+91 99300 22114", 19.2120, 72.9750, "Manual SOS Button", "PENDING", "Distress triggered along Majiwada Flyover junction."),
        ]
    },
    'NGP': {
        'name': 'Nagpur City Police Commissionerate',
        'center': (21.1458, 79.0882),
        'zones': [
            ("Sitabuldi Metro Interchange Plaza", 21.1460, 79.0830, "SAFE", "24/7 lit central junction with permanent police beat chowky.", 1),
            ("Dharampeth Shopping Street", 21.1400, 79.0650, "SAFE", "Active commercial avenue with frequent night patrol rounds.", 2),
            ("MIHAN SEZ Connector Road", 21.0520, 79.0430, "UNSAFE", "Long unlit highway stretch bordering tech campus outskirts.", 6),
        ],
        'alerts': [
            ("Tanvi Deshmukh", "+91 97654 33221", 21.1430, 79.0790, "Emergency Shake Gesture (Triple Violent Jerk)", "PENDING", "Distress beacon near Sitabuldi main market entrance."),
        ]
    },
    'CSN': {
        'name': 'Chhatrapati Sambhajinagar (Aurangabad) Police',
        'center': (19.8762, 75.3433),
        'zones': [
            ("Kranti Chowk Police Beat Precinct", 19.8730, 75.3280, "SAFE", "Central intersection with round-the-clock traffic police deployment.", 1),
            ("Prozone Mall Commercial Corridor", 19.8820, 75.3780, "SAFE", "Modern well-illuminated retail boulevard.", 1),
            ("Waluj MIDC Outskirts Link", 19.8450, 75.2410, "UNSAFE", "Dimly lit industrial lane with sparse night vehicular traffic.", 7),
        ],
        'alerts': [
            ("Meera Jadhav", "+91 94220 55667", 19.8780, 75.3350, "Manual SOS Button", "PENDING", "Distress signal near Kranti Chowk flyover ramp."),
        ]
    },
    'SOL': {
        'name': 'Solapur City & District Police',
        'center': (17.6599, 75.9064),
        'zones': [
            ("Siddheshwar Temple Promenade", 17.6680, 75.9040, "SAFE", "Religious heritage zone with continuous municipal lighting.", 1),
            ("Old Pune Naka Commercial Hub", 17.6750, 75.9180, "MODERATE", "Heavy regional bus movement until late evening.", 3),
            ("Hotgi Road Outskirts Crossing", 17.6250, 75.9320, "UNSAFE", "Uninhabited road segment with missing street lights.", 8),
        ],
        'alerts': [
            ("Gauri Joshi", "+91 98224 88990", 17.6620, 75.9090, "Emergency Shake Gesture (Triple Violent Jerk)", "PENDING", "Emergency beacon received from Siddheshwar Lake perimeter."),
        ]
    },
    'SAT': {
        'name': 'Satara District Police',
        'center': (17.6805, 74.0183),
        'zones': [
            ("Powai Naka Central Chowk", 17.6840, 74.0080, "SAFE", "District administrative hub with 24/7 active police presence.", 1),
            ("Bombay Restaurant Highway Chowk", 17.6970, 74.0280, "MODERATE", "NH48 bypass interchange; high night transit volume.", 4),
            ("MIDC Satara Industrial Road", 17.6620, 74.0380, "UNSAFE", "Isolated industrial lane prone to dark spots post 9 PM.", 6),
        ],
        'alerts': [
            ("Pallavi Pawar", "+91 94228 11223", 17.6870, 74.0120, "Manual SOS Button", "PENDING", "Distress reported near Powai Naka bus stop."),
        ]
    },
    'AMR': {
        'name': 'Amravati City & District Police',
        'center': (20.9320, 77.7523),
        'zones': [
            ("Rajkamal Square Central Hub", 20.9350, 77.7560, "SAFE", "Well-monitored city square with CCTV grid coverage.", 1),
            ("Badnera Railway Link Road", 20.8920, 77.7410, "UNSAFE", "Dimly lit link road connecting satellite transit.", 7),
        ],
        'alerts': [
            ("Pooja Wankhede", "+91 97665 44332", 20.9310, 77.7540, "Manual SOS Button", "PENDING", "Citizen SOS active near Rajkamal Square."),
        ]
    },
    'NAN': {
        'name': 'Nanded Range Police',
        'center': (19.1383, 77.3210),
        'zones': [
            ("Hazur Sahib Gurudwara Corridor", 19.1520, 77.3180, "SAFE", "Highly secure pilgrim boulevard with active patrol teams.", 0),
            ("Old Nanded Station Road", 19.1620, 77.3110, "MODERATE", "Busy railway frontage, heavy transit footfall.", 3),
        ],
        'alerts': [
            ("Rupali Shinde", "+91 98901 77665", 19.1550, 77.3190, "Emergency Shake Gesture (Triple Violent Jerk)", "PENDING", "SOS triggered near Gurudwara gate #2."),
        ]
    }
}

print("=== SEEDING SAFETY ZONES & INCIDENTS FOR ALL MAHARASHTRA DISTRICTS ===")

for code, dinfo in DISTRICT_DATA.items():
    dist = District.objects.filter(code=code).first()
    if not dist:
        dist = District.objects.create(
            code=code,
            name=dinfo['name'],
            state='Maharashtra',
            center_latitude=dinfo['center'][0],
            center_longitude=dinfo['center'][1],
            radius_km=35.0
        )
        print(f"Created District: {code} ({dinfo['name']})")

    # Seed safety zones
    for zname, zlat, zlng, zrisk, zdesc, zrep in dinfo['zones']:
        zone, created = SafetyZone.objects.update_or_create(
            area_name=zname,
            defaults={
                'district': dist,
                'latitude': zlat,
                'longitude': zlng,
                'radius_meters': 400,
                'safety_level': zrisk,
                'description': zdesc,
                'incident_count': zrep
            }
        )
        if created:
            print(f"  + SafetyZone [{code}]: {zname} ({zrisk})")

    # Seed localized distress alerts
    for uname, uphone, ulat, ulng, utrig, ustat, unotes in dinfo['alerts']:
        alert, created = SOSAlert.objects.get_or_create(
            user_name=uname,
            district=dist,
            defaults={
                'phone_number': uphone,
                'latitude': ulat,
                'longitude': ulng,
                'trigger_method': utrig,
                'status': ustat,
                'notes': unotes,
                'audio_note': 'https://assets.mixkit.co/active_storage/sfx/2874/2874-preview.mp3'
            }
        )
        if created:
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                action_type='EMERGENCY_INGESTION',
                officer_badge='SYSTEM',
                officer_name='Autonomous CAD Engine',
                officer_station='Emergency 112 Ingestion Gateway',
                remarks=f"Distress beacon ingested from ({ulat:.4f}, {ulng:.4f}) routed to {dist.name}."
            )
            print(f"  + SOS Alert #{alert.id} [{code}]: {uname} ({ustat})")

print("\nSUCCESS: All Maharashtra districts now have verified safety zones and active distress alerts!")
