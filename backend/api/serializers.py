from rest_framework import serializers
from django.contrib.auth.models import User
from .models import (
    District, PoliceOfficer, OfficerFaceProfile, UserProfile, EmergencyContact, 
    SOSAlert, DispatchAuditLog, SafetyZone, IncidentReport
)

class DistrictSerializer(serializers.ModelSerializer):
    class Meta:
        model = District
        fields = '__all__'

class PoliceOfficerSerializer(serializers.ModelSerializer):
    district_code = serializers.CharField(source='district.code', read_only=True)
    district_name = serializers.CharField(source='district.name', read_only=True)
    center_lat = serializers.FloatField(source='district.center_latitude', read_only=True)
    center_lng = serializers.FloatField(source='district.center_longitude', read_only=True)
    officer_full_name = serializers.SerializerMethodField()
    email = serializers.EmailField(source='user.email', read_only=True)

    class Meta:
        model = PoliceOfficer
        fields = ['id', 'badge_id', 'rank', 'station_name', 'phone_number', 'employee_code', 'is_state_admin', 'district_code', 'district_name', 'center_lat', 'center_lng', 'officer_full_name', 'email', 'facial_signature', 'photo_url']

    def get_officer_full_name(self, obj):
        name = f"{obj.user.first_name} {obj.user.last_name}".strip()
        return name if name else obj.user.username

class OfficerFaceProfileSerializer(serializers.ModelSerializer):
    district_name = serializers.CharField(source='district.name', read_only=True)
    has_biometric_vector = serializers.SerializerMethodField()

    class Meta:
        model = OfficerFaceProfile
        exclude = ['features_json']

    def get_has_biometric_vector(self, obj):
        fj = obj.features_json or ''
        return bool('"version": 2' in fj or '"version": 3' in fj or '"version":2' in fj or '"version":3' in fj) or (
            bool(obj.photo_url and obj.photo_url.startswith('data:image'))
        )

class DispatchAuditLogSerializer(serializers.ModelSerializer):
    formatted_time = serializers.DateTimeField(source='timestamp', format='%Y-%m-%d %H:%M:%S', read_only=True)

    class Meta:
        model = DispatchAuditLog
        fields = '__all__'

class UserProfileSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserProfile
        fields = ['phone_number', 'address']

class UserSerializer(serializers.ModelSerializer):
    profile = UserProfileSerializer(required=False)

    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'password', 'profile']
        extra_kwargs = {'password': {'write_only': True}}

    def create(self, validated_data):
        profile_data = validated_data.pop('profile', {})
        user = User.objects.create_user(**validated_data)
        UserProfile.objects.create(user=user, **profile_data)
        return user

class EmergencyContactSerializer(serializers.ModelSerializer):
    class Meta:
        model = EmergencyContact
        fields = '__all__'

class SOSAlertSerializer(serializers.ModelSerializer):
    district_code = serializers.CharField(source='district.code', read_only=True)
    district_name = serializers.CharField(source='district.name', read_only=True)
    audit_logs = DispatchAuditLogSerializer(many=True, read_only=True)

    class Meta:
        model = SOSAlert
        fields = '__all__'

class SafetyZoneSerializer(serializers.ModelSerializer):
    district_code = serializers.CharField(source='district.code', read_only=True)
    distance_km = serializers.FloatField(read_only=True, required=False)

    class Meta:
        model = SafetyZone
        fields = '__all__'

class IncidentReportSerializer(serializers.ModelSerializer):
    class Meta:
        model = IncidentReport
        fields = '__all__'
