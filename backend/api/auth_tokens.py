from django.core import signing
from .models import PoliceOfficer

TOKEN_SALT = 'safezone-cad-officer-v1'
TOKEN_MAX_AGE_SECONDS = 60 * 60 * 24 * 7  # 7 days


def issue_officer_token(officer: PoliceOfficer) -> str:
    """Create a cryptographically signed bearer token bound to a PoliceOfficer."""
    payload = {
        'officer_id': officer.id,
        'badge_id': officer.badge_id,
        'user_id': officer.user_id,
    }
    return signing.dumps(payload, salt=TOKEN_SALT)


def resolve_officer_from_request(request):
    """
    Extract and verify the PoliceOfficer from the Authorization: Bearer <token> header.
    Returns None if header is absent, malformed, expired, or invalid.
    """
    auth_header = request.META.get('HTTP_AUTHORIZATION', '') or ''
    if not auth_header.startswith('Bearer '):
        return None
    token = auth_header[7:].strip()
    if not token:
        return None
    try:
        payload = signing.loads(token, salt=TOKEN_SALT, max_age=TOKEN_MAX_AGE_SECONDS)
    except signing.BadSignature:
        return None
    officer_id = payload.get('officer_id')
    if not officer_id:
        return None
    return PoliceOfficer.objects.select_related('user', 'district').filter(id=officer_id).first()
