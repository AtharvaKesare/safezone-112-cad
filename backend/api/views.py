import math
import datetime
import re
import json
from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from rest_framework import viewsets, status
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.response import Response
from rest_framework.permissions import AllowAny
from django.contrib.auth.models import User
from django.contrib.auth import authenticate
from .models import (
    District, PoliceOfficer, OfficerFaceProfile, UserProfile, EmergencyContact,
    SOSAlert, DispatchAuditLog, SafetyZone, IncidentReport, DevicePushToken,
)
from .serializers import (
    DistrictSerializer, PoliceOfficerSerializer, OfficerFaceProfileSerializer,
    UserSerializer, EmergencyContactSerializer,
    SOSAlertSerializer, DispatchAuditLogSerializer,
    SafetyZoneSerializer, IncidentReportSerializer,
)
from .ml_engine import predict_safety_score, get_model_metrics
from .biometric_engine import extract_face_biometrics, match_face_in_registry, get_biometric_engine_info
from .auth_tokens import issue_officer_token, resolve_officer_from_request
from .realtime import broadcast_alert_event
from .push_notifications import send_citizen_push, is_valid_expo_token
from .telephony import get_telephony_status, initiate_bridge_call, normalize_phone_e164
from .guardian_notifier import notify_guardians_for_alert, get_guardian_sms_status

SENIOR_RANK_KEYWORDS = ('DGP', 'ADGP', 'DIG', 'ADDL. CP', 'JOINT COMMISSIONER', 'DIRECTOR GENERAL')
VALID_SOS_STATUSES = {code for code, _ in SOSAlert.STATUS_CHOICES}


def haversine_km(lat1, lon1, lat2, lon2):
    """Calculate Great-Circle distance in kilometers between two GPS points."""
    earth_r = 6371.0
    dlat = math.radians(lat2 - lat1)
    dlon = math.radians(lon2 - lon1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(dlon / 2) ** 2
    )
    c = 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))
    return round(earth_r * c, 2)


def find_nearest_district(lat, lng):
    """Find the nearest operational Maharashtra District center (excluding STATE_HQ)."""
    districts = District.objects.exclude(code='STATE_HQ')
    if not districts.exists():
        return None

    best_district = None
    min_distance = float('inf')
    for d in districts:
        km = haversine_km(lat, lng, d.center_latitude, d.center_longitude)
        if km < min_distance:
            min_distance = km
            best_district = d
    return best_district


def _can_modify_alert(officer: PoliceOfficer, alert: SOSAlert):
    """
    Enforce strict single-officer case ownership within a district.
    Returns (allowed_bool, error_message_or_none, is_senior_override_bool).
    - Senior rank / State HQ Super Admin can override any case.
    - Unclaimed alerts can be claimed/modified by any officer in the district.
    - Claimed alerts can only be modified by the owning officer (or senior rank).
    """
    if not officer.is_state_admin and officer.district_id != alert.district_id:
        return False, "Jurisdictional Violation: You cannot modify incidents outside your district.", False

    if alert.assigned_officer_id and alert.assigned_officer_id != officer.id:
        if officer.is_state_admin:
            return True, None, True
        owner_label = alert.officer_name or 'Assigned Officer'
        badge_label = alert.officer_badge or 'LOCKED'
        return (
            False,
            f"Case Locked: Already assigned to {owner_label} ({badge_label}). Only the handling officer or a senior State HQ rank can modify or resolve this case.",
            False,
        )

    return True, None, False


def _officer_full_name(officer: PoliceOfficer) -> str:
    return f"{officer.user.first_name} {officer.user.last_name}".strip() or officer.user.username


def _serialize_citizen_alert_summary(alert: SOSAlert):
    return {
        "id": alert.id,
        "status": alert.status,
        "created_at": alert.created_at,
        "district_code": alert.district.code if alert.district else None,
        "district_name": alert.district.name if alert.district else None,
        "officer_name": alert.officer_name,
        "officer_badge": alert.officer_badge,
        "officer_station": alert.officer_station,
        "latitude": alert.latitude,
        "longitude": alert.longitude,
        "phone_number": alert.phone_number,
        "user_name": alert.user_name,
        "trigger_method": alert.trigger_method,
        "dispatch_eta_minutes": alert.dispatch_eta_minutes,
        "ground_officer_name": alert.ground_officer_name,
        "ground_officer_phone": alert.ground_officer_phone,
        "dispatched_at": alert.dispatched_at,
        "strobe_active": alert.strobe_active,
        "strobe_triggered_at": alert.strobe_triggered_at,
        "strobe_triggered_by": alert.strobe_triggered_by,
        "fir_number": alert.fir_number,
        "fir_sent_at": alert.fir_sent_at,
        "fir_remarks": alert.fir_remarks,
        "fir_officer_name": alert.fir_officer_name,
        "fir_officer_badge": alert.fir_officer_badge,
        "fir_station": alert.fir_station,
    }


def _digits_tail10(phone_str):
    digits = ''.join(c for c in str(phone_str or '') if c.isdigit())
    return digits[-10:] if len(digits) >= 10 else digits


def _matching_phone_pks(queryset, field_name, phone_str):
    """Match records by normalized last-10 phone digits regardless of spaces or +91 prefixes."""
    tail = _digits_tail10(phone_str)
    if len(tail) < 7:
        return []
    return [obj.pk for obj in queryset if _digits_tail10(getattr(obj, field_name, '')) == tail]


def _is_senior_role(rank_title: str, district_code: str) -> bool:
    """Authoritatively determine State Admin / Senior clearance on the server."""
    if str(district_code or '').upper() == 'STATE_HQ':
        return True
    upper_rank = str(rank_title or '').upper()
    return any(kw in upper_rank for kw in SENIOR_RANK_KEYWORDS)


def _serialize_auth_response(officer: PoliceOfficer, message: str, biometric_meta=None):
    serializer = PoliceOfficerSerializer(officer)
    full_name = f"{officer.user.first_name} {officer.user.last_name}".strip() or officer.user.username
    district_name = officer.district.name if officer.district else "Maharashtra State Operations HQ"
    district_code = officer.district.code if officer.district else "STATE_HQ"
    payload = {
        "status": "AUTHENTICATED",
        "message": message,
        "token": issue_officer_token(officer),
        "officer": serializer.data,
        "username": officer.user.username,
        "full_name": full_name,
        "jurisdiction": district_name,
        "district_code": district_code,
        "is_senior_officer": officer.is_state_admin,
    }
    if biometric_meta is not None:
        payload["biometric_verification"] = biometric_meta
    return payload


def _resolve_officer_by_identifier(identifier: str):
    """Strictly match an officer by badge ID, username, email, or exact full name (no loose substrings)."""
    ident = (identifier or '').strip()
    if not ident:
        return None

    officer = PoliceOfficer.objects.select_related('user', 'district').filter(
        Q(badge_id__iexact=ident) |
        Q(user__username__iexact=ident) |
        Q(user__email__iexact=ident) |
        Q(email_id__iexact=ident)
    ).first()
    if officer:
        return officer

    parts = ident.split()
    if len(parts) >= 2:
        first = parts[0]
        last = ' '.join(parts[1:])
        return PoliceOfficer.objects.select_related('user', 'district').filter(
            user__first_name__iexact=first,
            user__last_name__iexact=last,
        ).first()
    return None


@api_view(['POST'])
@permission_classes([AllowAny])
def police_login(request):
    """Authenticate an officer using Badge ID / Exact Full Name + hashed Django password."""
    badge_id = str(request.data.get('badge_id', '')).strip()
    password = str(request.data.get('password', ''))

    if not badge_id or not password:
        return Response(
            {"error": "Badge ID / Full Name and Security Passcode are required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    officer = _resolve_officer_by_identifier(badge_id)
    if officer and officer.user.check_password(password):
        return Response(
            _serialize_auth_response(officer, "Badge authorization successful"),
            status=status.HTTP_200_OK,
        )

    return Response(
        {"error": "Access Denied: Invalid Officer Badge ID / Name or Security Passcode."},
        status=status.HTTP_401_UNAUTHORIZED,
    )


def _biometric_error_response(match_status, liveness_meta):
    if match_status == 'SPOOF_STATIC_FRAME':
        return Response(
            {
                "error": "Liveness Check Failed: Camera feed appears static or frozen. Please face the live camera directly.",
                "liveness": liveness_meta,
            },
            status=status.HTTP_401_UNAUTHORIZED,
        )
    if match_status == 'BLURRY_OR_DARK':
        return Response(
            {
                "error": "Optical Sensor Alert: Camera feed is too dark or blurry. Please improve lighting and hold steady.",
                "liveness": liveness_meta,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    if match_status == 'NO_FACE_DETECTED':
        return Response(
            {"error": "Optical Sensor Alert: No human face detected in camera viewfinder. Align your face inside the reticle."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if match_status == 'INVALID_IMAGE':
        return Response(
            {"error": "Optical Scanner Alert: Invalid or unreadable camera frame received."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    return Response(
        {"error": "Biometric Verification Failed: Face does not match any enrolled officer in the registry. Access Denied."},
        status=status.HTTP_401_UNAUTHORIZED,
    )


@api_view(['POST'])
@permission_classes([AllowAny])
def biometric_face_login(request):
    """
    Zero-Trust AI Biometric Facial Recognition & Liveness Verification Endpoint.
    Requires live optical frame(s) from webcam (captured_frame or frames burst).
    NO fallback to passwordless badge_id/identifier or default officers.
    """
    frames = request.data.get('frames')
    captured_frame = str(request.data.get('captured_frame', '')).strip()

    probe = None
    if isinstance(frames, list) and len(frames) > 0:
        valid_frames = [str(f).strip() for f in frames if str(f).strip().startswith('data:image')]
        if valid_frames:
            probe = valid_frames
    elif captured_frame.startswith('data:image'):
        probe = captured_frame

    if probe is None:
        return Response(
            {"error": "Optical Scanner Alert: Live camera frame is required for biometric authentication."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    all_profiles = list(OfficerFaceProfile.objects.select_related('officer', 'district').order_by('-enrolled_at'))
    if not all_profiles:
        return Response(
            {"error": "No officer face profiles enrolled in Biometric Registry. Please register at the Enrollment Station first."},
            status=status.HTTP_404_NOT_FOUND,
        )

    matched_prof, conf_str, match_score, match_status, liveness_meta = match_face_in_registry(probe, all_profiles)
    if match_status != 'MATCHED' or not matched_prof:
        return _biometric_error_response(match_status, liveness_meta)

    officer = matched_prof.officer or PoliceOfficer.objects.select_related('user', 'district').filter(
        badge_id__iexact=matched_prof.badge_id
    ).first()
    if not officer:
        return Response(
            {"error": f"Internal error: Face verified for {matched_prof.full_name} [{matched_prof.badge_id}], but police profile is not linked."},
            status=status.HTTP_404_NOT_FOUND,
        )

    liveness_summary = (
        f"PASSED ({liveness_meta.get('burst_frames_analyzed', 1)}-Frame Motion & Eye-Aligned Optical Check)"
        if liveness_meta.get('temporal_motion_mae') is not None
        else "PASSED (Live Optical Face Check)"
    )

    bio_meta = {
        "liveness_check": liveness_summary,
        "confidence_score": conf_str,
        "match_score": round(match_score, 4),
        "eye_aligned": bool(liveness_meta.get('eye_aligned', False)),
        "burst_frames": liveness_meta.get('burst_frames_analyzed', 1),
        "backend": liveness_meta.get('backend', 'opencv-v3-multi-descriptor'),
        "match_margin": liveness_meta.get('match_margin'),
        "landmark_vectors": 512 if liveness_meta.get('backend') == 'insightface-arcface-512d' else 6116,
        "face_hash": officer.facial_signature,
        "timestamp": datetime.datetime.now().isoformat(),
    }

    return Response(
        _serialize_auth_response(officer, "Biometric Facial Recognition Verified. Clearance Granted.", biometric_meta=bio_meta),
        status=status.HTTP_200_OK,
    )


@api_view(['GET'])
@permission_classes([AllowAny])
def list_biometric_officers(request):
    """Return enrolled officer face metadata (excluding raw vector features)."""
    profiles = OfficerFaceProfile.objects.select_related('district').order_by('-enrolled_at')
    serializer = OfficerFaceProfileSerializer(profiles, many=True)
    return Response(serializer.data, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def auto_detect_face(request):
    """Strictly detect officer only from a live optical camera frame (no fallback to random officers)."""
    captured_frame = str(request.data.get('captured_frame', '')).strip()
    if not captured_frame.startswith('data:image'):
        return Response(
            {"error": "Live captured_frame image is required for biometric face detection."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    profiles = list(OfficerFaceProfile.objects.select_related('officer', 'district'))
    matched_prof, conf_str, match_score, match_status, liveness_meta = match_face_in_registry(captured_frame, profiles)
    if match_status != 'MATCHED' or not matched_prof:
        return _biometric_error_response(match_status, liveness_meta)

    officer = matched_prof.officer or PoliceOfficer.objects.filter(badge_id__iexact=matched_prof.badge_id).first()
    officer_serializer = PoliceOfficerSerializer(officer) if officer else None
    return Response({
        "matched": True,
        "confidence": conf_str,
        "match_score": round(match_score, 4),
        "officer_detected": {
            "badge_id": profile_val(matched_prof, 'badge_id'),
            "full_name": matched_prof.full_name,
            "rank": matched_prof.rank,
            "station_name": matched_prof.station_name,
            "district_code": matched_prof.district_code,
            "district_name": matched_prof.district.name if matched_prof.district else "Maharashtra State HQ",
            "is_senior_officer": matched_prof.is_senior_officer,
        },
        "officer": officer_serializer.data if officer_serializer else None,
        "token": issue_officer_token(officer) if officer else None,
    }, status=status.HTTP_200_OK)


def profile_val(obj, attr):
    return getattr(obj, attr)


@api_view(['GET'])
@permission_classes([AllowAny])
def get_next_badge(request):
    """Auto-generate the next sequential, unique Officer Badge ID for a specified Maharashtra district."""
    district_code = str(request.query_params.get('district', 'PUN')).strip().upper()
    prefix_map = {
        'PUN': 'MH-PUN', 'MUM': 'MH-MUM', 'THN': 'MH-THN', 'NSK': 'MH-NSK',
        'NGP': 'MH-NGP', 'CSN': 'MH-CSN', 'SOL': 'MH-SOL', 'KOL': 'MH-KOL',
        'AMR': 'MH-AMR', 'NAN': 'MH-NAN', 'SAT': 'MH-SAT', 'STATE_HQ': 'MH-STATE-HQ',
    }
    prefix = prefix_map.get(district_code, f"MH-{district_code}")

    po_badges = list(PoliceOfficer.objects.filter(badge_id__istartswith=prefix).values_list('badge_id', flat=True))
    ofp_badges = list(OfficerFaceProfile.objects.filter(badge_id__istartswith=prefix).values_list('badge_id', flat=True))
    existing_badges = {b.strip().upper() for b in (po_badges + ofp_badges) if b}

    used_nums = set()
    for b in existing_badges:
        m = re.search(r'(\d+)$', b)
        if m:
            used_nums.add(int(m.group(1)))

    base = 300 if district_code == 'PUN' else 100
    candidate = base + 1
    while candidate in used_nums or f"{prefix}-{candidate}" in existing_badges:
        candidate += 1

    return Response({
        "district_code": district_code,
        "prefix": prefix,
        "next_badge_id": f"{prefix}-{candidate}",
    }, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def enroll_officer_face(request):
    """
    Enroll a new officer face profile (or update biometrics of an existing officer if their current
    passcode matches or caller holds a valid admin/self session token).
    """
    badge_id = str(request.data.get('badge_id', '')).strip().upper()
    full_name = str(request.data.get('full_name', '')).strip()
    rank = str(request.data.get('rank', 'Police Inspector (PI)')).strip()
    district_code = str(request.data.get('district_code', 'PUN')).strip().upper()
    station_name = str(request.data.get('station_name', 'City CAD Dispatch')).strip()
    photo_url = str(request.data.get('photo_url', '')).strip()
    passcode = str(request.data.get('passcode', '')).strip()

    if not badge_id or not full_name:
        return Response({"error": "Badge ID and Full Name are required."}, status=status.HTTP_400_BAD_REQUEST)
    if not passcode or len(passcode) < 4:
        return Response({"error": "Security PIN / Passcode must be at least 4 characters."}, status=status.HTTP_400_BAD_REQUEST)

    district = District.objects.filter(code__iexact=district_code).first()
    if not district:
        return Response({"error": f"Invalid Maharashtra district code: {district_code}"}, status=status.HTTP_400_BAD_REQUEST)

    # Server-derived senior clearance (never trust client-supplied is_senior_officer boolean)
    is_senior = _is_senior_role(rank, district_code)

    req_officer = resolve_officer_from_request(request)
    po = PoliceOfficer.objects.select_related('user').filter(badge_id__iexact=badge_id).first()

    if po:
        # Prevent unauthenticated overwriting of an existing officer badge unless they prove existing passcode or admin auth
        is_authorized_update = (
            (req_officer and (req_officer.is_state_admin or req_officer.id == po.id))
            or po.user.check_password(passcode)
        )
        if not is_authorized_update:
            return Response(
                {"error": f"Badge ID {badge_id} is already registered to another officer. Click 'Auto-Generate' for a fresh Badge ID, or enter that officer's current passcode."},
                status=status.HTTP_403_FORBIDDEN,
            )

    # Extract optical biometric signatures strictly from captured live camera snapshot
    feat, extract_status = extract_face_biometrics(photo_url)
    if extract_status in ('EMPTY', 'DECODE_ERROR'):
        return Response(
            {"error": "Biometric Requirement: Valid live webcam face snapshot is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if extract_status == 'BLURRY_OR_DARK':
        return Response(
            {"error": "Optical Scanner Alert: Snapshot is too dark or blurry. Please improve lighting and capture again."},
            status=status.HTTP_400_BAD_REQUEST,
        )
    if extract_status == 'NO_FACE' or feat is None:
        return Response(
            {"error": "Optical Scanner Alert: No human face detected in snapshot. Align your face inside the oval frame."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    features_payload = {
        "version": int(feat.get('version', 3)),
        "eye_aligned": bool(feat['eye_aligned']),
        "sharpness": feat['sharpness'],
        "glare_ratio": feat.get('glare_ratio', 0.0),
        "dhash": feat['dhash'],
        "hog_vector": [round(float(v), 5) for v in feat['hog_vector']],
        "zncc_vector": [round(float(v), 5) for v in feat['zncc_vector']],
    }
    if feat.get('lbp_vector') is not None:
        features_payload["lbp_vector"] = [round(float(v), 5) for v in feat['lbp_vector']]
    if feat.get('arcface_embedding') is not None:
        features_payload["arcface_embedding"] = [round(float(v), 6) for v in feat['arcface_embedding']]

    sig_ver = f"BIO-{badge_id}-V{features_payload['version']}"
    if po:
        po.user.first_name = full_name.split()[0]
        po.user.last_name = ' '.join(full_name.split()[1:]) if len(full_name.split()) > 1 else ''
        po.user.save()
        po.rank = rank
        po.station_name = station_name
        po.district = district
        po.is_state_admin = is_senior
        po.photo_url = photo_url
        po.facial_signature = sig_ver
        po.save()
    else:
        username = badge_id.lower().replace('-', '_')
        if User.objects.filter(username=username).exists():
            username = f"{username}_{int(datetime.datetime.now().timestamp())}"
        user = User.objects.create_user(
            username=username,
            password=passcode,
            first_name=full_name.split()[0],
            last_name=' '.join(full_name.split()[1:]) if len(full_name.split()) > 1 else '',
            email=f"{username}@police.maharashtra.gov.in",
        )
        po = PoliceOfficer.objects.create(
            user=user,
            badge_id=badge_id,
            rank=rank,
            station_name=station_name,
            district=district,
            is_state_admin=is_senior,
            email_id=user.email,
            photo_url=photo_url,
            facial_signature=sig_ver,
        )

    face_token = f"FACE_{badge_id.replace('-', '_')}"
    profile, _ = OfficerFaceProfile.objects.update_or_create(
        badge_id=badge_id,
        defaults={
            'officer': po,
            'full_name': full_name,
            'rank': rank,
            'station_name': station_name,
            'district': district,
            'district_code': district.code,
            'is_senior_officer': is_senior,
            'face_token': face_token,
            'facial_signature': sig_ver,
            'photo_url': photo_url,
            'features_json': json.dumps(features_payload),
        },
    )

    return Response({
        "message": f"Officer {full_name} [{badge_id}] successfully enrolled in Biometric Database.",
        "profile": OfficerFaceProfileSerializer(profile).data,
    }, status=status.HTTP_201_CREATED)


@api_view(['GET'])
@permission_classes([AllowAny])
def list_officers_directory(request):
    """Return active registered officers metadata."""
    officers = PoliceOfficer.objects.all().select_related('district', 'user')
    serializer = PoliceOfficerSerializer(officers, many=True)
    return Response(serializer.data, status=status.HTTP_200_OK)


def _derive_spatial_risk_context(lat, lng, hour, explicit_incidents=None, explicit_lighting=None, explicit_crowd=None):
    """Compute nearby zone & active alert incident counts and time-aware lighting/crowd levels."""
    nearby_zone_names = []
    zone_incidents = 0
    nearest_zone_dist = float('inf')
    nearest_zone_name = None
    nearest_zone_level = None

    for z in SafetyZone.objects.all():
        dist = haversine_km(lat, lng, z.latitude, z.longitude)
        if dist < nearest_zone_dist:
            nearest_zone_dist = dist
            nearest_zone_name = z.area_name
            nearest_zone_level = z.safety_level
        if dist <= 2.5:
            zone_incidents += max(0, int(z.incident_count))
            nearby_zone_names.append(z.area_name)

    active_sos_nearby = 0
    for s in SOSAlert.objects.filter(status__in=['PENDING', 'CALLING', 'CONFIRMED_DISPATCH']):
        if haversine_km(lat, lng, s.latitude, s.longitude) <= 2.5:
            active_sos_nearby += 1

    recent_reports_nearby = 0
    for r in IncidentReport.objects.all():
        if haversine_km(lat, lng, r.latitude, r.longitude) <= 2.5:
            recent_reports_nearby += 1

    derived_incidents = min(10, zone_incidents + active_sos_nearby + recent_reports_nearby)
    incident_count = int(explicit_incidents) if explicit_incidents is not None else derived_incidents

    # Contextual lighting and crowd estimation when not explicitly provided
    if 7 <= hour <= 18:
        base_light, base_crowd = 8, 7
    elif 19 <= hour <= 22 or hour == 6:
        base_light, base_crowd = 5, 4
    else:
        base_light, base_crowd = 2, 1

    if nearest_zone_dist <= 2.5 and nearest_zone_level == 'UNSAFE':
        base_light = max(1, base_light - 2)
        base_crowd = max(0, base_crowd - 2)
    elif nearest_zone_dist <= 2.5 and nearest_zone_level == 'SAFE':
        base_light = min(9, base_light + 1)
        base_crowd = min(9, base_crowd + 1)

    lighting_score = int(explicit_lighting) if explicit_lighting is not None else base_light
    crowd_score = int(explicit_crowd) if explicit_crowd is not None else base_crowd

    return incident_count, lighting_score, crowd_score, {
        "nearby_zone_incidents": zone_incidents,
        "active_sos_within_2_5km": active_sos_nearby,
        "nearest_zone": nearest_zone_name if nearest_zone_dist <= 10.0 else None,
        "nearest_zone_distance_km": round(nearest_zone_dist, 2) if nearest_zone_dist <= 10.0 else None,
        "nearest_zone_level": nearest_zone_level if nearest_zone_dist <= 10.0 else None,
    }


@api_view(['GET', 'POST'])
@permission_classes([AllowAny])
def predict_crime_risk(request):
    """
    Spatio-temporal Random Forest crime risk predictor.
    Derives nearby SafetyZone/SOS incident density and time-of-day context from GPS coordinates
    unless explicit features are supplied.
    """
    now = timezone.localtime(timezone.now())
    data = request.data if request.method == 'POST' else request.query_params

    try:
        hour = max(0, min(23, int(data.get('hour', now.hour))))
        day = max(0, min(6, int(data.get('day_of_week', now.weekday()))))

        lat = data.get('latitude') or data.get('lat')
        lng = data.get('longitude') or data.get('lng')

        explicit_inc = data.get('incident_count')
        explicit_light = data.get('lighting_score')
        explicit_crowd = data.get('crowd_score')

        spatial_meta = {}
        if lat is not None and lng is not None:
            f_lat, f_lng = float(lat), float(lng)
            incident_count, lighting_score, crowd_score, spatial_meta = _derive_spatial_risk_context(
                f_lat, f_lng, hour, explicit_inc, explicit_light, explicit_crowd
            )
        else:
            incident_count = int(explicit_inc if explicit_inc is not None else 2)
            lighting_score = int(explicit_light if explicit_light is not None else (8 if 7 <= hour <= 18 else (5 if 19 <= hour <= 22 else 2)))
            crowd_score = int(explicit_crowd if explicit_crowd is not None else (7 if 7 <= hour <= 18 else (4 if 19 <= hour <= 22 else 1)))

        result = predict_safety_score(
            hour=hour,
            day_of_week=day,
            incident_count=incident_count,
            lighting_score=lighting_score,
            crowd_score=crowd_score,
        )
        return Response({
            "status": "success",
            "prediction": result,
            "parameters": {
                "hour": hour,
                "day_of_week": day,
                "incident_count": incident_count,
                "lighting_score": lighting_score,
                "crowd_score": crowd_score,
                **spatial_meta,
            },
        }, status=status.HTTP_200_OK)
    except Exception as e:
        return Response({"error": str(e)}, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([AllowAny])
def register_push_token(request):
    """Register or refresh a citizen device's Expo Push Notification token."""
    phone = str(request.data.get('phone_number', '')).strip()
    token = str(request.data.get('expo_push_token', '')).strip()
    platform_name = str(request.data.get('platform', 'android')).strip()[:20]
    device_label = str(request.data.get('device_label', '')).strip()[:100]

    tail = _digits_tail10(phone)
    if len(tail) < 7:
        return Response({"error": "Valid citizen phone_number is required."}, status=status.HTTP_400_BAD_REQUEST)
    if not is_valid_expo_token(token):
        return Response({"error": "Valid Expo push token (ExponentPushToken[...]) is required."}, status=status.HTTP_400_BAD_REQUEST)

    rec, created = DevicePushToken.objects.update_or_create(
        expo_push_token=token,
        defaults={
            "phone_number": phone,
            "phone_tail10": tail,
            "platform": platform_name,
            "device_label": device_label,
        },
    )
    return Response({
        "status": "registered",
        "created": created,
        "id": rec.id,
        "platform": rec.platform,
    }, status=status.HTTP_201_CREATED if created else status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([AllowAny])
def ml_metrics(request):
    """Return transparent 5-fold CV evaluation metrics for the active risk classifier."""
    return Response(get_model_metrics(), status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([AllowAny])
def biometric_engine_info(request):
    """Return metadata describing the active biometric backend (OpenCV v3 or ArcFace 512-D)."""
    return Response(get_biometric_engine_info(), status=status.HTTP_200_OK)


@api_view(['GET'])
@permission_classes([AllowAny])
def telephony_status(request):
    """Report whether cloud VoIP bridging (Twilio/Exotel) and guardian SMS are configured."""
    return Response({**get_telephony_status(), "guardian_sms": get_guardian_sms_status()}, status=status.HTTP_200_OK)


@api_view(['POST'])
@permission_classes([AllowAny])
def register_user(request):
    serializer = UserSerializer(data=request.data)
    if serializer.is_valid():
        user = serializer.save()
        return Response({
            "message": "User registered successfully",
            "user_id": user.id,
            "username": user.username,
        }, status=status.HTTP_201_CREATED)
    return Response(serializer.errors, status=status.HTTP_400_BAD_REQUEST)


@api_view(['POST'])
@permission_classes([AllowAny])
def login_user(request):
    username = request.data.get('username')
    password = request.data.get('password')
    user = authenticate(username=username, password=password)
    if user:
        return Response({
            "message": "Login successful",
            "user_id": user.id,
            "username": user.username,
        }, status=status.HTTP_200_OK)
    return Response({"error": "Invalid credentials"}, status=status.HTTP_401_UNAUTHORIZED)


class DistrictViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = District.objects.all()
    serializer_class = DistrictSerializer
    permission_classes = [AllowAny]


class EmergencyContactViewSet(viewsets.ModelViewSet):
    queryset = EmergencyContact.objects.all()
    serializer_class = EmergencyContactSerializer
    permission_classes = [AllowAny]

    def get_queryset(self):
        phone = self.request.query_params.get('citizen_phone')
        if phone:
            pks = _matching_phone_pks(EmergencyContact.objects.all(), 'citizen_phone', phone)
            return EmergencyContact.objects.filter(pk__in=pks)
        return EmergencyContact.objects.all()

    def create(self, request, *args, **kwargs):
        citizen_phone = str(request.data.get('citizen_phone', '')).strip()
        contact_phone = str(request.data.get('phone_number', '')).strip()
        c_tail = _digits_tail10(citizen_phone)
        g_tail = _digits_tail10(contact_phone)
        if len(c_tail) >= 7 and len(g_tail) >= 7:
            for item in EmergencyContact.objects.all():
                if _digits_tail10(item.citizen_phone) == c_tail and _digits_tail10(item.phone_number) == g_tail:
                    serializer = self.get_serializer(item)
                    return Response(serializer.data, status=status.HTTP_200_OK)
        return super().create(request, *args, **kwargs)


class SOSAlertViewSet(viewsets.ModelViewSet):
    queryset = SOSAlert.objects.all().order_by('-created_at')
    serializer_class = SOSAlertSerializer
    permission_classes = [AllowAny]

    def perform_create(self, serializer):
        lat = float(serializer.validated_data.get('latitude', 18.6298))
        lng = float(serializer.validated_data.get('longitude', 73.7997))
        assigned_district = find_nearest_district(lat, lng)
        # Always ingest new citizen alerts in PENDING state (or validated status)
        alert = serializer.save(district=assigned_district, status='PENDING')

        DispatchAuditLog.objects.create(
            sos_alert=alert,
            officer_badge="SYSTEM",
            officer_name="Autonomous CAD Engine",
            officer_station="City 112 Ingestion Gateway",
            action_type="EMERGENCY_INGESTION",
            remarks=f"Distress beacon ingested from ({lat:.4f}, {lng:.4f}) routed to {assigned_district.name if assigned_district else 'Unassigned'}.",
        )
        broadcast_alert_event("sos_created", alert)

    def create(self, request, *args, **kwargs):
        try:
            lat = float(request.data.get('latitude', 0))
            lng = float(request.data.get('longitude', 0))
            if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                return Response({"error": "Invalid GPS coordinates."}, status=status.HTTP_400_BAD_REQUEST)
        except (TypeError, ValueError):
            return Response({"error": "Numeric latitude and longitude are required."}, status=status.HTTP_400_BAD_REQUEST)
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        alert = serializer.instance

        # Auto-notify all registered emergency guardians for this citizen's phone
        g_pks = _matching_phone_pks(
            EmergencyContact.objects.only('id', 'citizen_phone'),
            'citizen_phone',
            alert.phone_number,
        )
        guardians = list(EmergencyContact.objects.filter(pk__in=g_pks))
        guardian_dispatch = notify_guardians_for_alert(alert, guardians)
        if guardians:
            names = ", ".join(f"{g.name} ({g.phone_number})" for g in guardians[:5])
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer_badge="SYSTEM",
                officer_name="Guardian Alert Engine",
                officer_station="SafeZone Multi-Channel Dispatch",
                action_type="GUARDIAN_ALERT_DISPATCHED",
                remarks=(
                    f"Processed {len(guardians)} guardian(s) [{names}]. "
                    f"SMS mode: {guardian_dispatch['sms_mode']} (sent: {guardian_dispatch['sms_sent']}, failed: {guardian_dispatch['sms_failed']}). "
                    f"Push queued: {guardian_dispatch['push_dispatched']}."
                ),
            )
            alert = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').get(pk=alert.pk)

        payload = self.get_serializer(alert).data
        payload["guardian_dispatch"] = guardian_dispatch
        headers = self.get_success_headers(payload)
        return Response(payload, status=status.HTTP_201_CREATED, headers=headers)

    def list(self, request, *args, **kwargs):
        officer = resolve_officer_from_request(request)
        phone = request.query_params.get('phone_number')

        if not officer and not phone:
            return Response(
                {"error": "Officer CAD authorization token (or citizen phone_number filter) is required."},
                status=status.HTTP_401_UNAUTHORIZED,
            )

        queryset = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').order_by('-created_at')

        if phone:
            tail = _digits_tail10(phone)
            if len(tail) < 7:
                return Response({"error": "Valid phone_number filter required."}, status=status.HTTP_400_BAD_REQUEST)
            pks = _matching_phone_pks(SOSAlert.objects.only('id', 'phone_number'), 'phone_number', phone)
            queryset = queryset.filter(pk__in=pks)

        if officer:
            # Server-enforced multi-tenant district lock for non-State-Admin officers
            if not officer.is_state_admin:
                if not officer.district:
                    queryset = queryset.none()
                else:
                    queryset = queryset.filter(district=officer.district)
            else:
                district_code = request.query_params.get('district')
                if district_code and district_code not in ('ALL', 'STATE_HQ'):
                    queryset = queryset.filter(district__code__iexact=district_code)

        serializer = self.get_serializer(queryset, many=True)
        return Response(serializer.data)

    def retrieve(self, request, *args, **kwargs):
        alert = self.get_object()
        officer = resolve_officer_from_request(request)

        if officer:
            if not officer.is_state_admin and officer.district_id != alert.district_id:
                return Response(
                    {"error": "Forbidden: Alert is outside your assigned district jurisdiction."},
                    status=status.HTTP_403_FORBIDDEN,
                )
            return Response(self.get_serializer(alert).data)

        # Unauthenticated mobile client polling its active alert ID returns status summary only
        return Response(_serialize_citizen_alert_summary(alert))

    def update(self, request, *args, **kwargs):
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer authentication required."}, status=status.HTTP_401_UNAUTHORIZED)
        alert = self.get_object()
        allowed, err_msg, _ = _can_modify_alert(officer, alert)
        if not allowed:
            return Response({"error": err_msg}, status=status.HTTP_403_FORBIDDEN)
        return super().update(request, *args, **kwargs)

    def partial_update(self, request, *args, **kwargs):
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer authentication required."}, status=status.HTTP_401_UNAUTHORIZED)
        alert = self.get_object()
        allowed, err_msg, _ = _can_modify_alert(officer, alert)
        if not allowed:
            return Response({"error": err_msg}, status=status.HTTP_403_FORBIDDEN)
        return super().partial_update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        officer = resolve_officer_from_request(request)
        if not officer or not officer.is_state_admin:
            return Response({"error": "State HQ Admin clearance required to delete SOS records."}, status=status.HTTP_403_FORBIDDEN)
        return super().destroy(request, *args, **kwargs)

    @action(detail=True, methods=['post'])
    def claim_case(self, request, pk=None):
        """Atomically assign and lock an unclaimed SOS case to a single handling officer."""
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer CAD authorization token required."}, status=status.HTTP_401_UNAUTHORIZED)

        with transaction.atomic():
            try:
                alert = SOSAlert.objects.select_for_update().get(pk=pk)
            except SOSAlert.DoesNotExist:
                return Response({"error": "SOS alert not found."}, status=status.HTTP_404_NOT_FOUND)
            if not officer.is_state_admin and officer.district_id != alert.district_id:
                return Response(
                    {"error": "Jurisdictional Violation: You cannot claim incidents outside your district."},
                    status=status.HTTP_403_FORBIDDEN,
                )

            takeover = bool(request.data.get('force_override', False))
            if alert.assigned_officer_id and alert.assigned_officer_id != officer.id:
                if not (officer.is_state_admin and takeover):
                    return Response(
                        {"error": f"Case Locked: Already claimed by {alert.officer_name} ({alert.officer_badge}). Only the assigned officer or a senior State HQ rank can take over."},
                        status=status.HTTP_403_FORBIDDEN,
                    )

            auth_name = _officer_full_name(officer)
            was_reassign = bool(alert.assigned_officer_id and alert.assigned_officer_id != officer.id)
            prev_owner = f"{alert.officer_name} ({alert.officer_badge})" if was_reassign else ''
            alert.assigned_officer = officer
            alert.officer_badge = officer.badge_id
            alert.officer_name = auth_name
            alert.officer_station = officer.station_name
            alert.save()

            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer=officer,
                officer_badge=officer.badge_id,
                officer_name=auth_name,
                officer_station=officer.station_name,
                action_type="CASE_REASSIGNED_SENIOR_OVERRIDE" if was_reassign else "CASE_CLAIMED_AND_LOCKED",
                remarks=(
                    f"[SENIOR OVERRIDE] Case reassigned from {prev_owner} to {auth_name} ({officer.badge_id})."
                    if was_reassign
                    else f"Case claimed and locked exclusively to Officer {auth_name} ({officer.badge_id})."
                ),
            )

        refreshed = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').get(pk=alert.pk)
        broadcast_alert_event("case_claimed", refreshed)
        return Response({
            "message": f"Case #{alert.id} locked to {auth_name} ({officer.badge_id}).",
            "alert": self.get_serializer(refreshed).data,
        })

    @action(detail=False, methods=['get'])
    def active_alerts(self, request):
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer CAD authorization token required."}, status=status.HTTP_401_UNAUTHORIZED)

        qs = SOSAlert.objects.filter(status__in=['PENDING', 'CALLING', 'CONFIRMED_DISPATCH']).select_related('district')
        if not officer.is_state_admin:
            qs = qs.filter(district=officer.district) if officer.district else qs.none()
        else:
            district_code = request.query_params.get('district')
            if district_code and district_code not in ('ALL', 'STATE_HQ'):
                qs = qs.filter(district__code__iexact=district_code)

        serializer = self.get_serializer(qs.order_by('-created_at'), many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['patch'])
    def update_status(self, request, pk=None):
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer CAD authorization token required."}, status=status.HTTP_401_UNAUTHORIZED)

        with transaction.atomic():
            try:
                alert = SOSAlert.objects.select_for_update().get(pk=pk)
            except SOSAlert.DoesNotExist:
                return Response({"error": "SOS alert not found."}, status=status.HTTP_404_NOT_FOUND)
            allowed, err_msg, is_override = _can_modify_alert(officer, alert)
            if not allowed:
                return Response({"error": err_msg}, status=status.HTTP_403_FORBIDDEN)

            new_status = str(request.data.get('status', '')).strip()
            notes = str(request.data.get('notes', '')).strip()
            action_type = str(request.data.get('action_type', 'STATUS_CHANGE')).strip()

            if new_status and new_status not in VALID_SOS_STATUSES:
                return Response({"error": f"Invalid status '{new_status}'."}, status=status.HTTP_400_BAD_REQUEST)

            auth_name = _officer_full_name(officer)

            if new_status:
                alert.status = new_status
            if notes:
                alert.notes = notes

            # Capture ground unit details & ETA on dispatch
            dispatch_summary = ''
            if new_status == 'CONFIRMED_DISPATCH':
                eta_raw = request.data.get('dispatch_eta_minutes')
                try:
                    eta_val = int(eta_raw) if eta_raw not in (None, '') else (alert.dispatch_eta_minutes or 10)
                    eta_val = max(1, min(eta_val, 180))
                except (TypeError, ValueError):
                    eta_val = 10
                ground_name = str(request.data.get('ground_officer_name', '')).strip() or alert.ground_officer_name or auth_name
                ground_phone = str(request.data.get('ground_officer_phone', '')).strip() or alert.ground_officer_phone or officer.phone_number

                alert.dispatch_eta_minutes = eta_val
                alert.ground_officer_name = ground_name
                alert.ground_officer_phone = ground_phone
                alert.dispatched_at = timezone.now()
                dispatch_summary = f" Ground Unit: {ground_name} ({ground_phone}) | ETA: {eta_val} min."

            # Only assign ownership if unclaimed (senior override preserves original owner unless explicitly reassigned)
            if not alert.assigned_officer_id:
                alert.assigned_officer = officer
                alert.officer_badge = officer.badge_id
                alert.officer_name = auth_name
                alert.officer_station = officer.station_name

            alert.save()

            override_prefix = "[SENIOR OVERRIDE] " if is_override else ""
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer=officer,
                officer_badge=officer.badge_id,
                officer_name=auth_name,
                officer_station=officer.station_name,
                action_type=action_type,
                remarks=f"{override_prefix}{notes or f'Status transitioned to {alert.status}'}{dispatch_summary}".strip(),
            )

        refreshed = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').get(pk=alert.pk)
        broadcast_alert_event("sos_updated", refreshed)
        if new_status == 'CONFIRMED_DISPATCH':
            send_citizen_push(
                refreshed.phone_number,
                "Police Patrol Dispatched!",
                f"{refreshed.ground_officer_name} is on the way • ETA {refreshed.dispatch_eta_minutes} min ({refreshed.ground_officer_phone}).",
                data={"type": "CONFIRMED_DISPATCH", "alert_id": refreshed.id, "ground_officer_phone": refreshed.ground_officer_phone},
            )
        elif new_status == 'CALLING':
            send_citizen_push(
                refreshed.phone_number,
                "Police Verification Call",
                f"Officer {auth_name} ({officer.badge_id}) is verifying your SOS beacon.",
                data={"type": "CALLING", "alert_id": refreshed.id},
            )
        elif new_status == 'RESOLVED':
            send_citizen_push(
                refreshed.phone_number,
                "Emergency Case Resolved",
                f"Alert #{refreshed.id} marked safe & closed by Officer {auth_name}.",
                data={"type": "RESOLVED", "alert_id": refreshed.id},
            )
        elif new_status == 'FALSE_ALARM':
            send_citizen_push(
                refreshed.phone_number,
                "Alert Cleared (False Alarm)",
                f"Alert #{refreshed.id} was cleared by Officer {auth_name}.",
                data={"type": "FALSE_ALARM", "alert_id": refreshed.id},
            )
        return Response({
            "message": f"Alert #{alert.id} status updated to {alert.status}",
            "status": alert.status,
            "officer_badge": alert.officer_badge,
            "officer_name": alert.officer_name,
            "alert": self.get_serializer(refreshed).data,
        })

    @action(detail=True, methods=['post'])
    def initiate_call(self, request, pk=None):
        """
        Initiate a real two-way VoIP bridge call (Twilio/Exotel when env vars are set)
        or return a clean `tel:` fallback dial URL. Enforces single-officer case lock.
        """
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer CAD authorization token required."}, status=status.HTTP_401_UNAUTHORIZED)

        with transaction.atomic():
            try:
                alert = SOSAlert.objects.select_for_update().get(pk=pk)
            except SOSAlert.DoesNotExist:
                return Response({"error": "SOS alert not found."}, status=status.HTTP_404_NOT_FOUND)
            allowed, err_msg, is_override = _can_modify_alert(officer, alert)
            if not allowed:
                return Response({"error": err_msg}, status=status.HTTP_403_FORBIDDEN)

            auth_name = _officer_full_name(officer)
            officer_phone = str(request.data.get('officer_phone', '')).strip() or officer.phone_number
            target_phone = str(request.data.get('target_phone', '')).strip() or alert.phone_number

            try:
                call_result = initiate_bridge_call(officer_phone, target_phone)
            except Exception as exc:
                citizen_e164 = normalize_phone_e164(target_phone)
                call_result = {
                    "mode": "tel_fallback",
                    "provider": get_telephony_status().get("provider"),
                    "dial_url": f"tel:{citizen_e164}" if citizen_e164 else "",
                    "error": f"VoIP provider call failed ({exc}). Use direct dial fallback.",
                }

            if alert.status == 'PENDING':
                alert.status = 'CALLING'
            if not alert.assigned_officer_id:
                alert.assigned_officer = officer
                alert.officer_badge = officer.badge_id
                alert.officer_name = auth_name
                alert.officer_station = officer.station_name
            alert.save()

            override_prefix = "[SENIOR OVERRIDE] " if is_override else ""
            if call_result.get("mode") == "voip_bridge":
                action_type = "VOIP_CALL_INITIATED"
                remarks = f"{override_prefix}Bridged 2-way call via {call_result.get('provider')} ({call_result.get('call_sid')}) between {officer_phone} and {target_phone}."
            else:
                action_type = "TELEPHONE_VERIFICATION_INITIATED"
                remarks = f"{override_prefix}Officer [{officer.badge_id}] initiated verification call to {target_phone} (mode: tel_fallback)."

            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer=officer,
                officer_badge=officer.badge_id,
                officer_name=auth_name,
                officer_station=officer.station_name,
                action_type=action_type,
                remarks=remarks,
            )

        refreshed = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').get(pk=alert.pk)
        broadcast_alert_event("call_initiated", refreshed)
        send_citizen_push(
            refreshed.phone_number,
            "Police Verification Call",
            f"Officer {auth_name} ({officer.badge_id}) is calling you now.",
            data={"type": "CALLING", "alert_id": refreshed.id},
        )
        return Response({**call_result, "alert": self.get_serializer(refreshed).data}, status=status.HTTP_200_OK)

    @action(detail=True, methods=['post'])
    def send_fir(self, request, pk=None):
        """Register an official FIR / CAD Incident Report and dispatch it directly to the citizen's mobile app."""
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer CAD authorization token required."}, status=status.HTTP_401_UNAUTHORIZED)

        with transaction.atomic():
            try:
                alert = SOSAlert.objects.select_for_update().get(pk=pk)
            except SOSAlert.DoesNotExist:
                return Response({"error": "SOS alert not found."}, status=status.HTTP_404_NOT_FOUND)
            allowed, err_msg, is_override = _can_modify_alert(officer, alert)
            if not allowed:
                return Response({"error": err_msg}, status=status.HTTP_403_FORBIDDEN)

            auth_name = _officer_full_name(officer)
            remarks = str(request.data.get('remarks', '')).strip()
            is_resend = bool(alert.fir_sent_at)

            if not alert.fir_number:
                dist_code = alert.district.code if alert.district else 'MH'
                year = timezone.localtime(alert.created_at).year if alert.created_at else timezone.now().year
                alert.fir_number = f"MH-{dist_code}-{year}-{alert.id:04d}"

            alert.fir_sent_at = timezone.now()
            alert.fir_remarks = remarks or alert.fir_remarks or f"Official FIR / CAD incident report registered by {officer.station_name}."
            alert.fir_officer_name = auth_name
            alert.fir_officer_badge = officer.badge_id
            alert.fir_station = officer.station_name

            if not alert.assigned_officer_id:
                alert.assigned_officer = officer
                alert.officer_badge = officer.badge_id
                alert.officer_name = auth_name
                alert.officer_station = officer.station_name

            alert.save()

            override_prefix = "[SENIOR OVERRIDE] " if is_override else ""
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer=officer,
                officer_badge=officer.badge_id,
                officer_name=auth_name,
                officer_station=officer.station_name,
                action_type="FIR_RESENT_TO_CITIZEN" if is_resend else "FIR_REGISTERED_AND_SENT",
                remarks=f"{override_prefix}FIR {alert.fir_number} sent directly to citizen mobile app ({alert.phone_number}). {alert.fir_remarks}",
            )

        refreshed = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').get(pk=alert.pk)
        broadcast_alert_event("fir_sent", refreshed)
        send_citizen_push(
            refreshed.phone_number,
            f"Official Police FIR {refreshed.fir_number}",
            f"Issued by {officer.station_name}. Tap to view your official FIR copy.",
            data={"type": "FIR_RECEIVED", "alert_id": refreshed.id, "fir_number": refreshed.fir_number},
        )
        return Response({
            "message": f"FIR {alert.fir_number} sent directly to citizen mobile app.",
            "alert": self.get_serializer(refreshed).data,
        })

    @action(detail=True, methods=['post'])
    def toggle_strobe(self, request, pk=None):
        """
        Officer-controlled synchronized strobe/siren/flashlight locator beacon.
        ONLY the handling officer (or senior State HQ rank) can turn it off!
        """
        officer = resolve_officer_from_request(request)
        if not officer:
            return Response({"error": "Officer CAD authorization token required."}, status=status.HTTP_401_UNAUTHORIZED)

        with transaction.atomic():
            try:
                alert = SOSAlert.objects.select_for_update().get(pk=pk)
            except SOSAlert.DoesNotExist:
                return Response({"error": "SOS alert not found."}, status=status.HTTP_404_NOT_FOUND)
            allowed, err_msg, is_override = _can_modify_alert(officer, alert)
            if not allowed:
                return Response({"error": err_msg}, status=status.HTTP_403_FORBIDDEN)

            auth_name = _officer_full_name(officer)
            active_flag = request.data.get('active')
            if active_flag is None:
                target_active = not alert.strobe_active
            else:
                target_active = bool(active_flag) if isinstance(active_flag, bool) else str(active_flag).lower() in ('true', '1', 'yes', 'on')

            alert.strobe_active = target_active
            if target_active:
                alert.strobe_triggered_at = timezone.now()
                alert.strobe_triggered_by = f"Officer {auth_name} ({officer.badge_id})"
            if not alert.assigned_officer_id:
                alert.assigned_officer = officer
                alert.officer_badge = officer.badge_id
                alert.officer_name = auth_name
                alert.officer_station = officer.station_name
            alert.save()

            override_prefix = "[SENIOR OVERRIDE] " if is_override else ""
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer=officer,
                officer_badge=officer.badge_id,
                officer_name=auth_name,
                officer_station=officer.station_name,
                action_type="STROBE_BEACON_ACTIVATED" if target_active else "STROBE_BEACON_DEACTIVATED",
                remarks=(
                    f"{override_prefix}Locator strobe, siren & flashlight activated on citizen phone for ground unit visibility."
                    if target_active
                    else f"{override_prefix}Locator strobe, siren & flashlight turned off by handling officer {auth_name} ({officer.badge_id})."
                ),
            )

        refreshed = SOSAlert.objects.select_related('district').prefetch_related('audit_logs').get(pk=alert.pk)
        broadcast_alert_event("strobe_toggled", refreshed)
        send_citizen_push(
            refreshed.phone_number,
            "STROBE ALERT ACTIVATED" if target_active else "Strobe Alert Turned Off",
            (
                f"Handling Officer {auth_name} activated locator strobe, siren & flash."
                if target_active
                else f"Officer {auth_name} turned off the strobe alert."
            ),
            data={"type": "STROBE_ACTIVATED" if target_active else "STROBE_DEACTIVATED", "alert_id": refreshed.id},
        )
        return Response({
            "message": "Strobe alert ACTIVATED on citizen phone." if target_active else "Strobe alert turned OFF.",
            "strobe_active": alert.strobe_active,
            "alert": self.get_serializer(refreshed).data,
        })

    @action(detail=True, methods=['post'])
    def activate_strobe(self, request, pk=None):
        """
        Allow citizen to turn ON synchronized locator strobe/siren/flashlight.
        By security design, citizens CANNOT turn it OFF — only the handling officer can!
        """
        alert = self.get_object()
        req_tail = _digits_tail10(request.data.get('phone_number', ''))
        alert_tail = _digits_tail10(alert.phone_number)
        if req_tail and alert_tail and req_tail != alert_tail:
            return Response(
                {"error": "Phone number verification mismatch."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if not alert.strobe_active:
            alert.strobe_active = True
            alert.strobe_triggered_at = timezone.now()
            alert.strobe_triggered_by = f"Citizen {alert.user_name}"
            alert.save()
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer_badge="CITIZEN_APP",
                officer_name=alert.user_name,
                officer_station="Mobile Client Strobe Beacon",
                action_type="STROBE_BEACON_ACTIVATED",
                remarks="Citizen activated locator strobe, siren & flashlight. Only handling officer can turn it off.",
            )
            broadcast_alert_event("strobe_toggled", alert)

        return Response({
            "message": "Locator strobe activated. Only the handling officer can turn it off.",
            "strobe_active": True,
        })

    @action(detail=True, methods=['post'])
    def citizen_safe(self, request, pk=None):
        """Allow the citizen who triggered an active SOS alert to mark themselves safe (does NOT silence officer strobe)."""
        alert = self.get_object()
        req_tail = _digits_tail10(request.data.get('phone_number', ''))
        alert_tail = _digits_tail10(alert.phone_number)
        if req_tail and alert_tail and req_tail != alert_tail:
            return Response(
                {"error": "Phone number verification mismatch."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if alert.strobe_active:
            return Response(
                {"error": "Strobe alert is active. Only the handling officer can turn off the strobe and clear this alert."},
                status=status.HTTP_403_FORBIDDEN,
            )

        if alert.status not in ('RESOLVED', 'FALSE_ALARM'):
            alert.status = 'RESOLVED'
            alert.notes = "Citizen tapped 'I Am Safe' in mobile app to clear active distress beacon."
            alert.save()
            DispatchAuditLog.objects.create(
                sos_alert=alert,
                officer_badge="CITIZEN_APP",
                officer_name=alert.user_name,
                officer_station="Mobile Client Self-Check",
                action_type="CITIZEN_CONFIRMED_SAFE",
                remarks="Citizen cancelled active distress beacon via SafeZone Mobile App.",
            )
            broadcast_alert_event("sos_updated", alert)

        return Response({"message": f"Alert #{alert.id} cleared by citizen.", "status": alert.status})


class SafetyZoneViewSet(viewsets.ModelViewSet):
    queryset = SafetyZone.objects.all()
    serializer_class = SafetyZoneSerializer
    permission_classes = [AllowAny]

    def list(self, request, *args, **kwargs):
        lat_str = request.query_params.get('lat')
        lng_str = request.query_params.get('lng')
        district_code = request.query_params.get('district')

        qs = SafetyZone.objects.all().select_related('district')

        if lat_str and lng_str:
            try:
                user_lat = float(lat_str)
                user_lng = float(lng_str)
                nearest_district = find_nearest_district(user_lat, user_lng)
                if nearest_district:
                    qs = qs.filter(district=nearest_district)

                zones_with_dist = []
                for z in qs:
                    z.distance_km = haversine_km(user_lat, user_lng, z.latitude, z.longitude)
                    zones_with_dist.append(z)

                zones_with_dist.sort(key=lambda x: getattr(x, 'distance_km', 9999))
                return Response(self.get_serializer(zones_with_dist, many=True).data)
            except (ValueError, TypeError):
                pass

        if district_code and district_code not in ('ALL', 'STATE_HQ'):
            qs = qs.filter(district__code__iexact=district_code)

        return Response(self.get_serializer(qs, many=True).data)


class IncidentReportViewSet(viewsets.ModelViewSet):
    queryset = IncidentReport.objects.all().order_by('-created_at')
    serializer_class = IncidentReportSerializer
    permission_classes = [AllowAny]
