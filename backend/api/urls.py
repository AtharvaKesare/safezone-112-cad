from django.urls import path, include
from rest_framework.routers import DefaultRouter
from .views import (
    police_login, biometric_face_login, list_officers_directory, predict_crime_risk,
    list_biometric_officers, auto_detect_face, enroll_officer_face, get_next_badge,
    register_user, login_user, register_push_token, ml_metrics,
    biometric_engine_info, telephony_status,
    DistrictViewSet, EmergencyContactViewSet, SOSAlertViewSet,
    SafetyZoneViewSet, IncidentReportViewSet
)

router = DefaultRouter()
router.register(r'districts', DistrictViewSet)
router.register(r'contacts', EmergencyContactViewSet)
router.register(r'sos', SOSAlertViewSet)
router.register(r'safety-zones', SafetyZoneViewSet)
router.register(r'incidents', IncidentReportViewSet)

urlpatterns = [
    path('auth/police-login/', police_login, name='police_login'),
    path('auth/biometric-login/', biometric_face_login, name='biometric_face_login'),
    path('auth/officers-directory/', list_officers_directory, name='officers_directory'),
    path('biometric/officers/', list_biometric_officers, name='biometric_officers'),
    path('biometric/auto-detect/', auto_detect_face, name='auto_detect_face'),
    path('biometric/next-badge/', get_next_badge, name='next_badge'),
    path('biometric/enroll/', enroll_officer_face, name='enroll_officer_face'),
    path('biometric/engine-info/', biometric_engine_info, name='biometric_engine_info'),
    path('predict-risk/', predict_crime_risk, name='predict_risk'),
    path('ml/metrics/', ml_metrics, name='ml_metrics'),
    path('push/register/', register_push_token, name='register_push_token'),
    path('telephony/status/', telephony_status, name='telephony_status'),
    path('auth/register/', register_user, name='register'),
    path('auth/login/', login_user, name='login'),
    path('', include(router.urls)),
]
