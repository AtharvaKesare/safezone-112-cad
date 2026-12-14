import os
import django

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'safezone_core.settings')
django.setup()

from api.models import District, PoliceOfficer
from django.contrib.auth.models import User

# 1. Update / Create Nashik Officer
officer_nsk = PoliceOfficer.objects.filter(badge_id='MH-NSK-101').first()
if officer_nsk:
    officer_nsk.user.first_name = 'Sachin'
    officer_nsk.user.last_name = 'Gaikwad'
    officer_nsk.user.email = 'sachin.gaikwad@police.maharashtra.gov.in'
    officer_nsk.user.save()
    officer_nsk.email_id = 'sachin.gaikwad@police.maharashtra.gov.in'
    officer_nsk.rank = 'Senior Police Inspector (PI)'
    officer_nsk.station_name = 'Nashik City Central Police Station'
    officer_nsk.facial_signature = 'BIO-FACIAL-HASH-NSK-9921'
    officer_nsk.employee_code = 'MH-POL-44120'
    officer_nsk.save()
    print("Updated Nashik Officer:", officer_nsk)

# 2. Update / Create Pune Officer
officer_pun = PoliceOfficer.objects.filter(badge_id='MH-PUN-201').first()
if officer_pun:
    officer_pun.user.first_name = 'Vikram'
    officer_pun.user.last_name = 'Deshmukh'
    officer_pun.user.email = 'vikram.deshmukh@police.maharashtra.gov.in'
    officer_pun.user.save()
    officer_pun.email_id = 'vikram.deshmukh@police.maharashtra.gov.in'
    officer_pun.rank = 'Assistant Police Inspector (API)'
    officer_pun.station_name = 'Pimpri-Chinchwad CAD Dispatch Desk'
    officer_pun.facial_signature = 'BIO-FACIAL-HASH-PUN-8834'
    officer_pun.employee_code = 'MH-POL-55219'
    officer_pun.save()
    print("Updated Pune Officer:", officer_pun)

# 3. Update / Create State HQ Officer
officer_hq = PoliceOfficer.objects.filter(badge_id='MH-STATE-HQ').first()
if officer_hq:
    officer_hq.user.first_name = 'Shrikant'
    officer_hq.user.last_name = 'Jadhav'
    officer_hq.user.email = 'dgp.jadhav@police.maharashtra.gov.in'
    officer_hq.user.save()
    officer_hq.email_id = 'dgp.jadhav@police.maharashtra.gov.in'
    officer_hq.rank = 'Director General of Police (DGP)'
    officer_hq.station_name = 'Maharashtra Police State Operations Center'
    officer_hq.facial_signature = 'BIO-FACIAL-HASH-HQ-1001'
    officer_hq.employee_code = 'MH-POL-00001'
    officer_hq.save()
    print("Updated State HQ Officer:", officer_hq)

print("Biometric Officer Database Updated Successfully.")
