from django.db import models
from django.contrib.auth.models import User

class District(models.Model):
    code = models.CharField(max_length=20, unique=True)
    name = models.CharField(max_length=100)
    state = models.CharField(max_length=50, default='Maharashtra')
    center_latitude = models.FloatField()
    center_longitude = models.FloatField()
    radius_km = models.FloatField(default=35.0)

    def __str__(self):
        return f"{self.name} [{self.code}]"

class PoliceOfficer(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='police_profile')
    badge_id = models.CharField(max_length=50, unique=True)
    rank = models.CharField(max_length=50, default='Duty Officer / Dispatcher')
    station_name = models.CharField(max_length=120, default='Central Control Room')
    district = models.ForeignKey(District, on_delete=models.SET_NULL, null=True, blank=True, related_name='officers')
    phone_number = models.CharField(max_length=20, default='+91 20 2742 0000')
    employee_code = models.CharField(max_length=50, blank=True)
    is_state_admin = models.BooleanField(default=False)
    email_id = models.CharField(max_length=120, blank=True, help_text="Official email / Google ID")
    facial_signature = models.CharField(max_length=255, default='BIO-VERIFIED-V1', help_text="Biometric facial vector hash")
    photo_url = models.TextField(blank=True, default='', help_text="Officer face portrait URL or Base64 Data URI")

    def __str__(self):
        return f"{self.user.get_full_name() or self.user.username} [Badge: {self.badge_id}] - {self.station_name}"

class OfficerFaceProfile(models.Model):
    """
    Dedicated Biometric Face Registry Database for Police Officers.
    Enrolls officer face vectors, photo references, authorized rank, and jurisdictional assignments.
    Used by AI Biometric Face Recognition for zero-input auto-detection.
    """
    officer = models.OneToOneField(PoliceOfficer, on_delete=models.CASCADE, related_name='face_profile', null=True, blank=True)
    full_name = models.CharField(max_length=100)
    badge_id = models.CharField(max_length=50, unique=True)
    rank = models.CharField(max_length=80, default='Police Inspector & Dispatch Lead')
    station_name = models.CharField(max_length=150, default='City Control Room')
    district = models.ForeignKey(District, on_delete=models.SET_NULL, null=True, blank=True)
    district_code = models.CharField(max_length=20, default='PUN')
    is_senior_officer = models.BooleanField(default=False)
    face_token = models.CharField(max_length=100, unique=True, default='FACE_DEFAULT')
    facial_signature = models.CharField(max_length=255, default='BIO-128D-VECTOR')
    photo_url = models.TextField(blank=True, default='')
    features_json = models.TextField(blank=True, default='{"landmarks": 128, "liveness": "VERIFIED"}')
    enrolled_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Face Profile: {self.full_name} [{self.badge_id}] - {self.district_code}"

class UserProfile(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, related_name='profile')
    phone_number = models.CharField(max_length=15, blank=True)
    address = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.user.username} ({self.phone_number})"

class EmergencyContact(models.Model):
    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='emergency_contacts', null=True, blank=True)
    citizen_phone = models.CharField(max_length=20, blank=True, help_text="Phone of citizen who registered this contact")
    name = models.CharField(max_length=100)
    phone_number = models.CharField(max_length=15)
    relationship = models.CharField(max_length=50, blank=True)
    is_primary = models.BooleanField(default=False)

    def __str__(self):
        return f"{self.name} ({self.phone_number}) - Guardian for {self.citizen_phone or 'User'}"

class SOSAlert(models.Model):
    STATUS_CHOICES = [
        ('PENDING', 'Pending Verification'),
        ('CALLING', 'Calling Citizen for Verification'),
        ('CONFIRMED_DISPATCH', 'Confirmed Emergency / Police Dispatched'),
        ('FALSE_ALARM', 'Accidental / False Alarm'),
        ('RESOLVED', 'Resolved / Safe'),
    ]

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name='sos_alerts', null=True, blank=True)
    user_name = models.CharField(max_length=100, default='Anonymous/Guest')
    phone_number = models.CharField(max_length=20, default='+91 98765 43210')
    latitude = models.FloatField()
    longitude = models.FloatField()
    district = models.ForeignKey(District, on_delete=models.SET_NULL, null=True, blank=True, related_name='alerts')
    status = models.CharField(max_length=30, choices=STATUS_CHOICES, default='PENDING')
    trigger_method = models.CharField(max_length=50, default='Button Press')

    # Duty Officer Accountability Fields
    assigned_officer = models.ForeignKey(PoliceOfficer, on_delete=models.SET_NULL, null=True, blank=True, related_name='handled_alerts')
    officer_badge = models.CharField(max_length=50, blank=True, help_text="Badge of officer who took charge of case")
    officer_name = models.CharField(max_length=100, blank=True, help_text="Name of officer who handled case")
    officer_station = models.CharField(max_length=120, blank=True, help_text="Station of operating officer")

    notes = models.TextField(blank=True, help_text="Notes from police verification call")
    audio_note = models.TextField(blank=True, help_text="Evidence clip tag/URL/DataURI")

    # Dispatch Ground Unit & ETA Fields
    dispatch_eta_minutes = models.IntegerField(null=True, blank=True, help_text="Estimated arrival time in minutes")
    ground_officer_name = models.CharField(max_length=100, blank=True, default='', help_text="Ground response officer heading to citizen")
    ground_officer_phone = models.CharField(max_length=30, blank=True, default='', help_text="Direct contact number of ground response officer")
    dispatched_at = models.DateTimeField(null=True, blank=True, help_text="Timestamp when ground unit was dispatched")

    # Synchronized Emergency Strobe, Siren & Flashlight Alert Fields (Officer-only turn off)
    strobe_active = models.BooleanField(default=False, help_text="Active synchronized strobe/siren/torch alert")
    strobe_triggered_at = models.DateTimeField(null=True, blank=True)
    strobe_triggered_by = models.CharField(max_length=120, blank=True, default='', help_text="Who triggered strobe (citizen or officer)")

    # Official FIR / CAD Incident Report Delivery Fields
    fir_number = models.CharField(max_length=50, blank=True, default='', help_text="Official generated FIR / CAD dossier ID")
    fir_sent_at = models.DateTimeField(null=True, blank=True, help_text="Timestamp when FIR was registered and sent to citizen app")
    fir_remarks = models.TextField(blank=True, default='', help_text="Officer FIR summary, sections, or instructions sent to citizen")
    fir_officer_name = models.CharField(max_length=100, blank=True, default='')
    fir_officer_badge = models.CharField(max_length=50, blank=True, default='')
    fir_station = models.CharField(max_length=120, blank=True, default='')

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"SOS #{self.id} - {self.user_name} (Handled by: {self.officer_badge or 'Unclaimed'})"

class DispatchAuditLog(models.Model):
    """
    Tamper-proof legal accountability trail:
    Records every single action taken on a distress call,
    the exact officer responsible, station, timestamp, and action description.
    """
    sos_alert = models.ForeignKey(SOSAlert, on_delete=models.CASCADE, related_name='audit_logs')
    officer = models.ForeignKey(PoliceOfficer, on_delete=models.SET_NULL, null=True, blank=True)
    officer_badge = models.CharField(max_length=50)
    officer_name = models.CharField(max_length=100)
    officer_station = models.CharField(max_length=120)
    action_type = models.CharField(max_length=100) # e.g. CASE_OPENED, CALL_INITIATED, PATROL_DISPATCHED, FALSE_ALARM, RESOLVED
    remarks = models.TextField(blank=True)
    timestamp = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"Audit: Alert #{self.sos_alert.id} | {self.action_type} by {self.officer_name} ({self.officer_badge}) at {self.timestamp}"

class SafetyZone(models.Model):
    SAFETY_LEVEL_CHOICES = [
        ('SAFE', 'Safe Area (Green)'),
        ('MODERATE', 'Moderate Risk (Yellow)'),
        ('UNSAFE', 'High Risk Zone (Red)'),
    ]

    district = models.ForeignKey(District, on_delete=models.SET_NULL, null=True, blank=True, related_name='safety_zones')
    area_name = models.CharField(max_length=150)
    latitude = models.FloatField()
    longitude = models.FloatField()
    radius_meters = models.IntegerField(default=500)
    safety_level = models.CharField(max_length=20, choices=SAFETY_LEVEL_CHOICES, default='SAFE')
    incident_count = models.IntegerField(default=0)
    description = models.TextField(blank=True)
    last_updated = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"{self.area_name} [{self.safety_level}]"

class IncidentReport(models.Model):
    user = models.ForeignKey(User, on_delete=models.SET_NULL, null=True, blank=True)
    district = models.ForeignKey(District, on_delete=models.SET_NULL, null=True, blank=True, related_name='incident_reports')
    incident_type = models.CharField(max_length=100)
    latitude = models.FloatField()
    longitude = models.FloatField()
    description = models.TextField()
    created_at = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return f"{self.incident_type} at ({self.latitude}, {self.longitude})"


class DevicePushToken(models.Model):
    """Stores Expo Push Notification tokens keyed by normalized citizen phone digits."""
    phone_number = models.CharField(max_length=24)
    phone_tail10 = models.CharField(max_length=12, db_index=True)
    expo_push_token = models.CharField(max_length=255, unique=True)
    platform = models.CharField(max_length=20, blank=True, default='android')
    device_label = models.CharField(max_length=100, blank=True, default='')
    updated_at = models.DateTimeField(auto_now=True)

    def __str__(self):
        return f"PushToken ({self.phone_tail10}) [{self.platform}]"
