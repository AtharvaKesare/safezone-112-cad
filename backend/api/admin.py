from django.contrib import admin
from .models import (
    District,
    PoliceOfficer,
    OfficerFaceProfile,
    UserProfile,
    EmergencyContact,
    SOSAlert,
    DispatchAuditLog,
    SafetyZone,
    IncidentReport,
)

admin.site.register(District)
admin.site.register(PoliceOfficer)
admin.site.register(OfficerFaceProfile)
admin.site.register(UserProfile)
admin.site.register(EmergencyContact)
admin.site.register(SOSAlert)
admin.site.register(DispatchAuditLog)
admin.site.register(SafetyZone)
admin.site.register(IncidentReport)
