import base64
import json
import cv2
import numpy as np
from django.contrib.auth.models import User
from rest_framework.test import APITestCase
from api.models import District, PoliceOfficer, OfficerFaceProfile, SOSAlert, SafetyZone, EmergencyContact


def _make_synthetic_face_data_uri(seed_val=1, brightness_shift=0):
    """
    Generate a Haar-detectable synthetic shaded face image for self-contained biometric testing
    without relying on external files or live database fixtures.
    """
    c = np.full((240, 240, 3), 50, dtype=np.uint8)
    base_skin = max(90, min(220, 175 + brightness_shift))
    cv2.ellipse(c, (120, 125), (65, 85), 0, 0, 360, (base_skin, base_skin, base_skin), -1)
    # Dark eye band (key Haar feature)
    eye_band = max(40, min(140, 90 + brightness_shift))
    cv2.rectangle(c, (72, 92), (168, 118), (eye_band, eye_band, eye_band), -1)
    # Bright nose bridge & cheeks
    bridge = min(245, base_skin + 40)
    cv2.rectangle(c, (111, 88), (129, 145), (bridge, bridge, bridge), -1)
    cv2.ellipse(c, (88, 136), (14, 10), 0, 0, 360, (min(240, base_skin + 20),) * 3, -1)
    cv2.ellipse(c, (152, 136), (14, 10), 0, 0, 360, (min(240, base_skin + 20),) * 3, -1)
    # Eyes
    cv2.circle(c, (92, 106), 7, (235, 235, 235), -1)
    cv2.circle(c, (92, 106), 4, (20, 20, 20), -1)
    cv2.circle(c, (148, 106), 7, (235, 235, 235), -1)
    cv2.circle(c, (148, 106), 4, (20, 20, 20), -1)
    # Mouth
    cv2.rectangle(c, (98, 162), (142, 174), (65, 65, 65), -1)
    # Distinct facial characteristics for seed 2 (thick dark brow/beard shadow)
    if seed_val == 2:
        cv2.rectangle(c, (70, 62), (170, 84), (35, 35, 35), -1)
        cv2.circle(c, (82, 145), 14, (55, 55, 55), -1)
        cv2.circle(c, (158, 145), 14, (55, 55, 55), -1)
        cv2.rectangle(c, (88, 152), (152, 195), (50, 50, 50), -1)

    c = cv2.GaussianBlur(c, (3, 3), 0.7)
    ok, buf = cv2.imencode('.jpg', c)
    assert ok
    b64 = base64.b64encode(buf.tobytes()).decode('ascii')
    return f"data:image/jpeg;base64,{b64}"


class SafeZoneIntegrationTests(APITestCase):
    def setUp(self):
        self.pun = District.objects.create(code='PUN', name='Pune & PCMC', center_latitude=18.5204, center_longitude=73.8567)
        self.nsk = District.objects.create(code='NSK', name='Nashik Police', center_latitude=19.9975, center_longitude=73.7898)
        self.hq = District.objects.create(code='STATE_HQ', name='State HQ', center_latitude=18.9220, center_longitude=72.8347)

        u1 = User.objects.create_user(username='atharva', password='strong_pun_pwd', first_name='Atharva', last_name='Kesare')
        self.off_pun = PoliceOfficer.objects.create(user=u1, badge_id='MH-PUN-019', rank='Police Inspector (PI)', station_name='PCMC CAD', district=self.pun, is_state_admin=False)

        u2 = User.objects.create_user(username='sachin', password='strong_nsk_pwd', first_name='Sachin', last_name='Gaikwad')
        self.off_nsk = PoliceOfficer.objects.create(user=u2, badge_id='MH-NSK-101', rank='Senior Inspector', station_name='Nashik CAD', district=self.nsk, is_state_admin=False)

        u_hq = User.objects.create_user(username='dgp', password='strong_hq_pwd', first_name='Shrikant', last_name='Jadhav')
        self.off_hq = PoliceOfficer.objects.create(user=u_hq, badge_id='MH-STATE-HQ', rank='Director General of Police (DGP)', station_name='State HQ', district=self.hq, is_state_admin=True)

        SafetyZone.objects.create(district=self.pun, area_name='Safe Campus', latitude=18.6186, longitude=73.7481, safety_level='SAFE', incident_count=0)
        SafetyZone.objects.create(district=self.nsk, area_name='Risky Alley', latitude=19.9980, longitude=73.7900, safety_level='UNSAFE', incident_count=8)

    def _login_badge(self, badge_id, password):
        res = self.client.post('/api/auth/police-login/', {'badge_id': badge_id, 'password': password}, format='json')
        self.assertEqual(res.status_code, 200)
        return res.json()['token']

    def test_badge_login_blocks_backdoors_and_substrings(self):
        # Backdoor universal passwords must fail
        for pwd in ['1234', 'police123', 'admin123']:
            r = self.client.post('/api/auth/police-login/', {'badge_id': 'MH-PUN-019', 'password': pwd}, format='json')
            self.assertEqual(r.status_code, 401)

        # Single character substring lookup must fail even with real password
        r_sub = self.client.post('/api/auth/police-login/', {'badge_id': 'a', 'password': 'strong_pun_pwd'}, format='json')
        self.assertEqual(r_sub.status_code, 401)

        # Exact name + real password succeeds and returns signed token
        r_ok = self.client.post('/api/auth/police-login/', {'badge_id': 'Atharva Kesare', 'password': 'strong_pun_pwd'}, format='json')
        self.assertEqual(r_ok.status_code, 200)
        self.assertIn('token', r_ok.json())

    def test_multi_tenant_server_enforced_district_isolation(self):
        # Citizen triggers alerts in PUN and NSK
        r1 = self.client.post('/api/sos/', {
            'user_name': 'Sneha', 'phone_number': '+91 99237 86789',
            'latitude': 18.6186, 'longitude': 73.7481, 'trigger_method': 'Shake',
        }, format='json')
        self.assertEqual(r1.status_code, 201)
        pun_alert_id = r1.json()['id']

        r2 = self.client.post('/api/sos/', {
            'user_name': 'Anjali', 'phone_number': '+91 94222 11001',
            'latitude': 19.9980, 'longitude': 73.7900, 'trigger_method': 'SOS',
        }, format='json')
        self.assertEqual(r2.status_code, 201)
        nsk_alert_id = r2.json()['id']

        # Anonymous request without phone_number rejected
        r_anon = self.client.get('/api/sos/')
        self.assertEqual(r_anon.status_code, 401)

        # Unauthenticated PATCH status rejected
        r_unauth_patch = self.client.patch(f'/api/sos/{pun_alert_id}/update_status/', {'status': 'RESOLVED'}, format='json')
        self.assertEqual(r_unauth_patch.status_code, 401)

        # Pune officer querying ?district=NSK still ONLY gets PUN alerts!
        pun_token = self._login_badge('MH-PUN-019', 'strong_pun_pwd')
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {pun_token}')
        r_list = self.client.get('/api/sos/?district=NSK')
        self.assertEqual(r_list.status_code, 200)
        ids = [a['id'] for a in r_list.json()]
        self.assertEqual(ids, [pun_alert_id])

        # Pune officer cannot modify Nashik alert
        r_cross = self.client.patch(f'/api/sos/{nsk_alert_id}/update_status/', {'status': 'RESOLVED'}, format='json')
        self.assertEqual(r_cross.status_code, 403)

        # Pune officer updates Pune alert; accountability derived strictly from token
        r_upd = self.client.patch(f'/api/sos/{pun_alert_id}/update_status/', {
            'status': 'CONFIRMED_DISPATCH', 'action_type': 'PATROL_DISPATCHED',
            'officer_badge': 'SPOOFED-BADGE', 'officer_name': 'Fake',
        }, format='json')
        self.assertEqual(r_upd.status_code, 200)
        self.assertEqual(r_upd.json()['officer_badge'], 'MH-PUN-019')
        self.assertEqual(r_upd.json()['officer_name'], 'Atharva Kesare')

        # State HQ admin sees both
        hq_token = self._login_badge('MH-STATE-HQ', 'strong_hq_pwd')
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {hq_token}')
        r_hq = self.client.get('/api/sos/')
        self.assertEqual(len(r_hq.json()), 2)

    def test_citizen_safe_beacon_clearance(self):
        r = self.client.post('/api/sos/', {
            'user_name': 'Sneha', 'phone_number': '+91 99237 86789',
            'latitude': 18.6186, 'longitude': 73.7481,
        }, format='json')
        aid = r.json()['id']

        # Wrong citizen phone rejected
        r_bad = self.client.post(f'/api/sos/{aid}/citizen_safe/', {'phone_number': '+91 11111 11111'}, format='json')
        self.assertEqual(r_bad.status_code, 403)

        # Matching citizen phone clears alert & writes audit log
        r_ok = self.client.post(f'/api/sos/{aid}/citizen_safe/', {'phone_number': '9923786789'}, format='json')
        self.assertEqual(r_ok.status_code, 200)
        self.assertEqual(SOSAlert.objects.get(id=aid).status, 'RESOLVED')

    def test_spatial_ml_risk_distinguishes_safe_vs_unsafe_context(self):
        r_safe = self.client.post('/api/predict-risk/', {'latitude': 18.6186, 'longitude': 73.7481, 'hour': 14}, format='json')
        self.assertEqual(r_safe.status_code, 200)
        self.assertEqual(r_safe.json()['prediction']['safety_level'], 'SAFE')

        r_unsafe = self.client.post('/api/predict-risk/', {'latitude': 19.9980, 'longitude': 73.7900, 'hour': 1}, format='json')
        self.assertEqual(r_unsafe.status_code, 200)
        self.assertEqual(r_unsafe.json()['prediction']['safety_level'], 'UNSAFE')
        self.assertGreater(r_unsafe.json()['parameters']['incident_count'], r_safe.json()['parameters']['incident_count'])

    def test_zero_trust_biometrics_enrollment_and_anti_spoofing(self):
        # Passwordless badge bypass must fail
        r_bypass = self.client.post('/api/auth/biometric-login/', {'badge_id': 'MH-STATE-HQ'}, format='json')
        self.assertEqual(r_bypass.status_code, 400)

        face_1 = _make_synthetic_face_data_uri(seed_val=1, brightness_shift=0)
        face_1_var = _make_synthetic_face_data_uri(seed_val=1, brightness_shift=8)
        face_stranger = _make_synthetic_face_data_uri(seed_val=2, brightness_shift=0)

        # Attempting to hijack existing DGP badge with wrong passcode returns 403
        r_hijack = self.client.post('/api/biometric/enroll/', {
            'badge_id': 'MH-STATE-HQ', 'full_name': 'Attacker', 'rank': 'DGP',
            'district_code': 'STATE_HQ', 'photo_url': face_1, 'passcode': 'wrongpass',
        }, format='json')
        self.assertEqual(r_hijack.status_code, 403)

        # Enroll new PUN officer even if client sneaks is_senior_officer=True -> server forces False for PI!
        r_enroll = self.client.post('/api/biometric/enroll/', {
            'badge_id': 'MH-PUN-399', 'full_name': 'Demo Officer',
            'rank': 'Police Inspector (PI)', 'district_code': 'PUN',
            'photo_url': face_1, 'passcode': 'sec9999', 'is_senior_officer': True,
        }, format='json')
        self.assertEqual(r_enroll.status_code, 201)
        self.assertFalse(r_enroll.json()['profile']['is_senior_officer'])

        # Frozen identical burst (spoof static replay) rejected
        r_static = self.client.post('/api/auth/biometric-login/', {'frames': [face_1, face_1]}, format='json')
        self.assertEqual(r_static.status_code, 401)

        # Live burst with natural frame variation matches enrolled officer & issues token
        r_live = self.client.post('/api/auth/biometric-login/', {'frames': [face_1, face_1_var]}, format='json')
        self.assertEqual(r_live.status_code, 200)
        self.assertEqual(r_live.json()['officer']['badge_id'], 'MH-PUN-399')
        self.assertIn('token', r_live.json())

        # Distinct stranger face is strictly rejected with 401
        face_stranger_var = _make_synthetic_face_data_uri(seed_val=2, brightness_shift=7)
        r_stranger = self.client.post('/api/auth/biometric-login/', {'frames': [face_stranger, face_stranger_var]}, format='json')
        self.assertEqual(r_stranger.status_code, 401)

    def test_emergency_contacts_deduplication(self):
        r1 = self.client.post('/api/contacts/', {
            'citizen_phone': '+91 99237 86789', 'name': 'Papa', 'phone_number': '+91 98220 11111', 'relationship': 'Father',
        }, format='json')
        self.assertEqual(r1.status_code, 201)
        r2 = self.client.post('/api/contacts/', {
            'citizen_phone': '9923786789', 'name': 'Papa', 'phone_number': '9822011111', 'relationship': 'Father',
        }, format='json')
        self.assertEqual(r2.status_code, 200)
        self.assertEqual(EmergencyContact.objects.count(), 1)

    def test_single_officer_case_lock_eta_and_strobe_controls(self):
        # Second officer inside the SAME PUN district
        u_pun2 = User.objects.create_user(username='vikram', password='strong_pun2_pwd', first_name='Vikram', last_name='Deshmukh')
        PoliceOfficer.objects.create(
            user=u_pun2, badge_id='MH-PUN-201', rank='API',
            station_name='PCMC CAD', district=self.pun, is_state_admin=False,
            phone_number='+91 98200 12345',
        )

        # Citizen triggers SOS in Pune
        r_sos = self.client.post('/api/sos/', {
            'user_name': 'Karjat Citizen', 'phone_number': '+91 91111 22222',
            'latitude': 18.6186, 'longitude': 73.7481, 'trigger_method': 'SOS',
        }, format='json')
        self.assertEqual(r_sos.status_code, 201)
        aid = r_sos.json()['id']

        tok_pun1 = self._login_badge('MH-PUN-019', 'strong_pun_pwd')
        tok_pun2 = self._login_badge('MH-PUN-201', 'strong_pun2_pwd')
        tok_hq = self._login_badge('MH-STATE-HQ', 'strong_hq_pwd')

        # Officer 1 claims & locks the case
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok_pun1}')
        r_claim = self.client.post(f'/api/sos/{aid}/claim_case/', {}, format='json')
        self.assertEqual(r_claim.status_code, 200)
        self.assertEqual(r_claim.json()['alert']['officer_badge'], 'MH-PUN-019')

        # Officer 1 dispatches ground unit with ETA & phone
        r_disp = self.client.patch(f'/api/sos/{aid}/update_status/', {
            'status': 'CONFIRMED_DISPATCH',
            'action_type': 'PATROL_DISPATCHED',
            'dispatch_eta_minutes': 8,
            'ground_officer_name': 'PSI Kiran More',
            'ground_officer_phone': '+91 98200 77777',
        }, format='json')
        self.assertEqual(r_disp.status_code, 200)
        self.assertEqual(r_disp.json()['alert']['dispatch_eta_minutes'], 8)
        self.assertEqual(r_disp.json()['alert']['ground_officer_name'], 'PSI Kiran More')
        self.assertEqual(r_disp.json()['alert']['ground_officer_phone'], '+91 98200 77777')

        # Officer 2 (SAME district!) is BLOCKED from modifying, claiming, sending FIR, or resolving
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok_pun2}')
        self.assertEqual(self.client.patch(f'/api/sos/{aid}/update_status/', {'status': 'RESOLVED'}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/sos/{aid}/claim_case/', {}, format='json').status_code, 403)
        self.assertEqual(self.client.post(f'/api/sos/{aid}/send_fir/', {'remarks': 'nope'}, format='json').status_code, 403)

        # Citizen activates strobe -> cannot clear alert via citizen_safe while strobe is active
        self.client.credentials()
        self.assertEqual(self.client.post(f'/api/sos/{aid}/activate_strobe/', {'phone_number': '9111122222'}, format='json').status_code, 200)
        self.assertEqual(self.client.post(f'/api/sos/{aid}/citizen_safe/', {'phone_number': '9111122222'}, format='json').status_code, 403)

        # Citizen polling returns ETA, ground officer phone, and strobe_active=True
        poll = self.client.get(f'/api/sos/{aid}/').json()
        self.assertTrue(poll['strobe_active'])
        self.assertEqual(poll['dispatch_eta_minutes'], 8)
        self.assertEqual(poll['ground_officer_phone'], '+91 98200 77777')

        # Officer 2 CANNOT turn off Officer 1's strobe
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok_pun2}')
        self.assertEqual(self.client.post(f'/api/sos/{aid}/toggle_strobe/', {'active': False}, format='json').status_code, 403)

        # Senior rank (State HQ DGP) CAN override strobe & resolve
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok_hq}')
        r_off = self.client.post(f'/api/sos/{aid}/toggle_strobe/', {'active': False}, format='json')
        self.assertEqual(r_off.status_code, 200)
        self.assertFalse(r_off.json()['strobe_active'])
        r_res = self.client.patch(f'/api/sos/{aid}/update_status/', {'status': 'RESOLVED', 'action_type': 'CASE_RESOLVED'}, format='json')
        self.assertEqual(r_res.status_code, 200)

    def test_push_token_registration_and_upsert(self):
        # Reject invalid token
        r_bad_tok = self.client.post('/api/push/register/', {
            'phone_number': '+91 98220 55555',
            'expo_push_token': 'not-a-valid-token',
        }, format='json')
        self.assertEqual(r_bad_tok.status_code, 400)

        # Reject invalid phone
        r_bad_phone = self.client.post('/api/push/register/', {
            'phone_number': '123',
            'expo_push_token': 'ExponentPushToken[abc123XYZ]',
        }, format='json')
        self.assertEqual(r_bad_phone.status_code, 400)

        # Register valid token -> 201
        r1 = self.client.post('/api/push/register/', {
            'phone_number': '+91 98220 55555',
            'expo_push_token': 'ExponentPushToken[safezone_test_001]',
            'platform': 'android',
            'device_label': 'Test Phone',
        }, format='json')
        self.assertEqual(r1.status_code, 201)
        self.assertTrue(r1.json()['created'])

        # Upsert same token with updated phone -> 200
        r2 = self.client.post('/api/push/register/', {
            'phone_number': '+91 98220 66666',
            'expo_push_token': 'ExponentPushToken[safezone_test_001]',
            'platform': 'android',
        }, format='json')
        self.assertEqual(r2.status_code, 200)
        self.assertFalse(r2.json()['created'])

    def test_telephony_status_and_initiate_call_with_case_lock(self):
        # Public status endpoint reports clean fallback mode when VoIP env vars unset
        r_st = self.client.get('/api/telephony/status/')
        self.assertEqual(r_st.status_code, 200)
        self.assertIn('voip_configured', r_st.json())
        self.assertIn('mode', r_st.json())

        # Create alert and second officer in PUN
        u2 = User.objects.create_user(username='kiran', password='strong_kiran_pwd', first_name='Kiran', last_name='More')
        PoliceOfficer.objects.create(user=u2, badge_id='MH-PUN-202', rank='API', station_name='PCMC CAD', district=self.pun, is_state_admin=False)

        r_sos = self.client.post('/api/sos/', {
            'user_name': 'Priya Test', 'phone_number': '+91 97777 88888',
            'latitude': 18.6186, 'longitude': 73.7481, 'trigger_method': 'SOS',
        }, format='json')
        aid = r_sos.json()['id']

        # Unauthenticated call fails -> 401
        self.assertEqual(self.client.post(f'/api/sos/{aid}/initiate_call/', {}, format='json').status_code, 401)

        # Officer 1 initiates call -> CALLING + tel_fallback dial_url + locks case
        tok1 = self._login_badge('MH-PUN-019', 'strong_pun_pwd')
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok1}')
        r_call = self.client.post(f'/api/sos/{aid}/initiate_call/', {'officer_phone': '+91 98200 11111'}, format='json')
        self.assertEqual(r_call.status_code, 200)
        self.assertEqual(r_call.json()['mode'], 'tel_fallback')
        self.assertTrue(r_call.json()['dial_url'].startswith('tel:+919777788888'))
        self.assertEqual(r_call.json()['alert']['status'], 'CALLING')
        self.assertEqual(r_call.json()['alert']['officer_badge'], 'MH-PUN-019')

        # Nonexistent alert -> 404
        self.assertEqual(self.client.post('/api/sos/999999/initiate_call/', {}, format='json').status_code, 404)

        # Officer 2 locked out -> 403
        tok2 = self._login_badge('MH-PUN-202', 'strong_kiran_pwd')
        self.client.credentials(HTTP_AUTHORIZATION=f'Bearer {tok2}')
        self.assertEqual(self.client.post(f'/api/sos/{aid}/initiate_call/', {}, format='json').status_code, 403)

    def test_ml_metrics_and_biometric_v3_with_v2_compat(self):
        # ML metrics endpoint reports 5-fold CV stats
        r_ml = self.client.get('/api/ml/metrics/')
        self.assertEqual(r_ml.status_code, 200)
        ml = r_ml.json()
        self.assertIn('dataset_source', ml)
        self.assertIn('selected_model', ml)
        self.assertGreaterEqual(ml['cv_accuracy_pct'], 85.0)
        self.assertEqual(len(ml['confusion_matrix']), 3)
        self.assertIn('vulnerability_index', ml['feature_importances'])

        # Biometric engine info endpoint reports OpenCV v3 descriptor metadata
        r_bio = self.client.get('/api/biometric/engine-info/')
        self.assertEqual(r_bio.status_code, 200)
        self.assertEqual(r_bio.json()['active_backend'], 'opencv-v3-multi-descriptor')
        self.assertIn('descriptors', r_bio.json())

        # Enroll fresh face -> stores v3 descriptor with 256-D spatial LBP
        face_1 = _make_synthetic_face_data_uri(seed_val=1, brightness_shift=0)
        face_1_var = _make_synthetic_face_data_uri(seed_val=1, brightness_shift=8)
        r_enroll = self.client.post('/api/biometric/enroll/', {
            'badge_id': 'MH-PUN-401', 'full_name': 'V3 Officer',
            'rank': 'Police Inspector (PI)', 'district_code': 'PUN',
            'photo_url': face_1, 'passcode': 'sec9999',
        }, format='json')
        self.assertEqual(r_enroll.status_code, 201)

        prof = OfficerFaceProfile.objects.get(badge_id='MH-PUN-401')
        feats = json.loads(prof.features_json)
        self.assertEqual(feats.get('version'), 3)
        self.assertEqual(len(feats.get('lbp_vector', [])), 256)

        # Downgrade stored profile to v2 schema (no lbp_vector) -> login must STILL succeed
        v2_feats = dict(feats)
        v2_feats['version'] = 2
        v2_feats.pop('lbp_vector', None)
        prof.features_json = json.dumps(v2_feats)
        prof.save()

        r_v2_login = self.client.post('/api/auth/biometric-login/', {'frames': [face_1, face_1_var]}, format='json')
        self.assertEqual(r_v2_login.status_code, 200)
        self.assertEqual(r_v2_login.json()['officer']['badge_id'], 'MH-PUN-401')

    def test_sos_auto_dispatches_registered_guardians(self):
        # Register 2 mandatory guardians for citizen
        self.client.post('/api/contacts/', {
            'citizen_phone': '+91 95555 11111',
            'name': 'Mother',
            'phone_number': '+91 98220 11111',
            'relationship': 'Parent',
        }, format='json')
        self.client.post('/api/contacts/', {
            'citizen_phone': '+91 95555 11111',
            'name': 'Brother',
            'phone_number': '+91 98220 22222',
            'relationship': 'Sibling',
        }, format='json')

        # Trigger SOS -> backend automatically discovers & processes both guardians
        r = self.client.post('/api/sos/', {
            'user_name': 'Aarohi Test',
            'phone_number': '9555511111',
            'latitude': 18.6186,
            'longitude': 73.7481,
            'trigger_method': 'SOS',
        }, format='json')
        self.assertEqual(r.status_code, 201)
        gd = r.json().get('guardian_dispatch', {})
        self.assertEqual(gd.get('total_guardians'), 2)
        self.assertEqual(len(gd.get('recipients', [])), 2)
        self.assertIn('maps_url', gd)
        actions = [log['action_type'] for log in r.json().get('audit_logs', [])]
        self.assertIn('GUARDIAN_ALERT_DISPATCHED', actions)

        # Telephony status reports both VoIP and guardian SMS configuration
        t_st = self.client.get('/api/telephony/status/').json()
        self.assertIn('guardian_sms', t_st)
        self.assertIn('sms_configured', t_st['guardian_sms'])
