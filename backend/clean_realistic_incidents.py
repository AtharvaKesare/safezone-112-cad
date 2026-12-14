import os
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safezone_core.settings')
django.setup()

from api.models import District, SOSAlert, DispatchAuditLog, PoliceOfficer

print("Cleaning up old SOS cases...")
DispatchAuditLog.objects.all().delete()
SOSAlert.objects.all().delete()

pun_dist = District.objects.filter(code='PUN').first()
kol_dist = District.objects.filter(code='KOL').first()
mum_dist = District.objects.filter(code='MUM').first()
nsk_dist = District.objects.filter(code='NSK').first()
ngp_dist = District.objects.filter(code='NGP').first()

atharva = PoliceOfficer.objects.filter(badge_id='MH-PUN-019').first()
sachin = PoliceOfficer.objects.filter(badge_id='MH-NSK-101').first()

pune_cases = [
    {
        "user_name": "Sneha Gavandi",
        "phone_number": "+91 99237 86789",
        "latitude": 18.6186,
        "longitude": 73.7481,
        "trigger_method": "Emergency Shake Gesture (Triple Violent Jerk)",
        "status": "PENDING",
        "notes": "Citizen triggered distress beacon via triple-jerk shake detection near Tathawade College corridor.",
        "officer": None,
        "officer_badge": "",
        "officer_name": "",
        "officer_station": "",
    },
    {
        "user_name": "Ananya Deshmukh",
        "phone_number": "+91 94220 55112",
        "latitude": 18.5293,
        "longitude": 73.8402,
        "trigger_method": "Manual SOS Button",
        "status": "CONFIRMED_DISPATCH",
        "notes": "Distress verified over citizen verification call. Quick Response Patrol Van #4 dispatched to FC Road Shivajinagar.",
        "officer": atharva,
        "officer_badge": "MH-PUN-019",
        "officer_name": "Atharva Kesare",
        "officer_station": "Pimpri-Chinchwad CAD Control Desk",
    },
    {
        "user_name": "Pooja Kulkarni",
        "phone_number": "+91 98231 44556",
        "latitude": 18.5913,
        "longitude": 73.7389,
        "trigger_method": "Emergency Shake Gesture (Triple Violent Jerk)",
        "status": "FALSE_ALARM",
        "notes": "Citizen confirmed phone dropped on pavement during evening jog. Verified accidental motion; marked false alarm.",
        "officer": atharva,
        "officer_badge": "MH-PUN-019",
        "officer_name": "Atharva Kesare",
        "officer_station": "Pimpri-Chinchwad CAD Control Desk",
    },
    {
        "user_name": "Rohan Shinde",
        "phone_number": "+91 98900 12345",
        "latitude": 18.5074,
        "longitude": 73.8077,
        "trigger_method": "Manual SOS Button",
        "status": "RESOLVED",
        "notes": "Patrol secured scene near Kothrud Metro station exit. Citizen escorted home safely. Case closed.",
        "officer": atharva,
        "officer_badge": "MH-PUN-019",
        "officer_name": "Atharva Kesare",
        "officer_station": "Pimpri-Chinchwad CAD Control Desk",
    },
]

for c in pune_cases:
    alert = SOSAlert.objects.create(
        user_name=c['user_name'],
        phone_number=c['phone_number'],
        latitude=c['latitude'],
        longitude=c['longitude'],
        trigger_method=c['trigger_method'],
        status=c['status'],
        notes=c['notes'],
        district=pun_dist,
        assigned_officer=c['officer'],
        officer_badge=c['officer_badge'],
        officer_name=c['officer_name'],
        officer_station=c['officer_station'],
        audio_note='',
    )
    DispatchAuditLog.objects.create(
        sos_alert=alert,
        action_type='EMERGENCY_INGESTION',
        officer_badge='SYSTEM',
        officer_name='Autonomous CAD Gateway',
        officer_station='Emergency 112 Ingestion Desk',
        remarks=f"Live distress signal received from ({c['latitude']}, {c['longitude']}) in {pun_dist.name}.",
    )
    if c['status'] == 'CONFIRMED_DISPATCH':
        DispatchAuditLog.objects.create(
            sos_alert=alert,
            officer=c['officer'],
            action_type='PATROL_DISPATCHED',
            officer_badge=c['officer_badge'],
            officer_name=c['officer_name'],
            officer_station=c['officer_station'],
            remarks="Citizen distress confirmed by duty officer. Quick Response Patrol deployed.",
        )
    elif c['status'] == 'FALSE_ALARM':
        DispatchAuditLog.objects.create(
            sos_alert=alert,
            officer=c['officer'],
            action_type='MARKED_FALSE_ALARM',
            officer_badge=c['officer_badge'],
            officer_name=c['officer_name'],
            officer_station=c['officer_station'],
            remarks="Accidental trigger verified with citizen over phone. Case cleared.",
        )
    elif c['status'] == 'RESOLVED':
        DispatchAuditLog.objects.create(
            sos_alert=alert,
            officer=c['officer'],
            action_type='CASE_RESOLVED',
            officer_badge=c['officer_badge'],
            officer_name=c['officer_name'],
            officer_station=c['officer_station'],
            remarks="Patrol secured scene. Citizen confirmed safe. Incident case officially closed.",
        )
    print(f"Created Pune Case #{alert.id}: {c['user_name']} ({c['status']})")

other_districts = [
    (kol_dist, "Prerana Jadhav", "+91 98221 99887", 16.7012, 74.2415, "Emergency Shake Gesture", "PENDING", "Distress near Rankala Lake approach road, Kolhapur.", None),
    (mum_dist, "Pooja Singhania", "+91 98200 12345", 19.0680, 72.8690, "Manual SOS Button", "PENDING", "Distress signal near BKC G-Block commercial complex, Mumbai.", None),
    (nsk_dist, "Anjali Deshmukh", "+91 94222 11001", 19.9980, 73.7890, "Manual SOS Button", "CONFIRMED_DISPATCH", "Distress confirmed along College Road, Nashik.", sachin),
    (ngp_dist, "Tanvi Deshmukh", "+91 97654 33221", 21.1430, 79.0790, "Emergency Shake Gesture", "PENDING", "Distress near Sitabuldi Metro Plaza, Nagpur.", None),
]

for d, uname, uphone, ulat, ulng, utrig, ustat, unotes, off_obj in other_districts:
    if d:
        off_name = f"{off_obj.user.first_name} {off_obj.user.last_name}".strip() if off_obj else ""
        alert = SOSAlert.objects.create(
            user_name=uname,
            phone_number=uphone,
            latitude=ulat,
            longitude=ulng,
            trigger_method=utrig,
            status=ustat,
            notes=unotes,
            district=d,
            assigned_officer=off_obj,
            officer_badge=off_obj.badge_id if off_obj else "",
            officer_name=off_name,
            officer_station=off_obj.station_name if off_obj else "",
            audio_note='',
        )
        DispatchAuditLog.objects.create(
            sos_alert=alert,
            action_type='EMERGENCY_INGESTION',
            officer_badge='SYSTEM',
            officer_name='Autonomous CAD Gateway',
            officer_station='Emergency 112 Ingestion Desk',
            remarks=f"Distress beacon ingested from ({ulat}, {ulng}) routed to {d.name}.",
        )
        if ustat == 'CONFIRMED_DISPATCH' and off_obj:
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer=off_obj,
                action_type='PATROL_DISPATCHED',
                officer_badge=off_obj.badge_id,
                officer_name=off_name,
                officer_station=off_obj.station_name,
                remarks="Quick Response Patrol deployed to College Road corridor.",
            )
        print(f"Created District Case #{alert.id} [{d.code}]: {uname} ({ustat})")

print("\nSUCCESS: Database cleaned with consistent officer badges, audit logs, and zero fake audio links.")
