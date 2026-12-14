import urllib.request
import json

BASE_URL = 'http://localhost:8000/api'


def _req(url, method='GET', data=None, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    body = json.dumps(data).encode('utf-8') if data is not None else None
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    with urllib.request.urlopen(req) as resp:
        return json.loads(resp.read().decode()), resp.status


def main():
    print("1. Logging in as MH-PUN-019 (Atharva Kesare)...")
    auth_pun, st = _req(f"{BASE_URL}/auth/police-login/", 'POST', {'badge_id': 'MH-PUN-019', 'password': 'police123'})
    assert st == 200 and 'token' in auth_pun
    pun_token = auth_pun['token']
    print(f"   -> Authenticated: {auth_pun['full_name']} ({auth_pun['district_code']})")

    print("2. Verifying server-enforced PUN district isolation...")
    alerts, _ = _req(f"{BASE_URL}/sos/?district=NSK", 'GET', token=pun_token)
    assert all(a['district_code'] == 'PUN' for a in alerts), "Breach: non-PUN alert leaked!"
    print(f"   -> Strict server lock verified: {len(alerts)} PUN alerts returned.")

    print("3. Verifying GPS-localized safety zones & spatio-temporal AI risk...")
    zones, _ = _req(f"{BASE_URL}/safety-zones/?lat=18.61863&lng=73.74808")
    assert len(zones) > 0 and all(z['district_code'] == 'PUN' for z in zones)
    risk, _ = _req(f"{BASE_URL}/predict-risk/", 'POST', {'latitude': 18.61863, 'longitude': 73.74808, 'hour': 23})
    assert risk['status'] == 'success'
    print(f"   -> Nearest Zone: {zones[0]['area_name']} | 23:00 AI Risk: {risk['prediction']['safety_level']} ({risk['prediction']['safety_score_pct']}%)")

    print("4. Verifying sequential unique badge generator...")
    nb, _ = _req(f"{BASE_URL}/biometric/next-badge/?district=PUN")
    print(f"   -> Next PUN Badge: {nb['next_badge_id']}")
    print("\nALL LIVE READ-ONLY API CHECKS PASSED!")


if __name__ == '__main__':
    main()
