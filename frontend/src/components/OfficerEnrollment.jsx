import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Camera,
  ArrowLeft,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  UserCheck,
  Sparkles,
  Award
} from 'lucide-react';
import { API_BASE, authHeaders } from '../config';
import './OfficerEnrollment.css';

export const MAHARASHTRA_DISTRICTS = [
  { code: 'PUN', name: 'Pune & Pimpri-Chinchwad Commissionerate', station: 'Pimpri-Chinchwad CAD Control Desk', prefix: 'MH-PUN' },
  { code: 'MUM', name: 'Mumbai City & Suburban Commissionerate', station: 'Mumbai Central 112 Command Center', prefix: 'MH-MUM' },
  { code: 'THN', name: 'Thane & Navi Mumbai Police Commissionerate', station: 'Thane City Police Dispatch Desk', prefix: 'MH-THN' },
  { code: 'NSK', name: 'Nashik City & Rural Police', station: 'Nashik City Central Police Station', prefix: 'MH-NSK' },
  { code: 'NGP', name: 'Nagpur City Police Commissionerate', station: 'Nagpur Emergency Response Center', prefix: 'MH-NGP' },
  { code: 'CSN', name: 'Chhatrapati Sambhajinagar (Aurangabad) Police', station: 'Sambhajinagar CAD Control Room', prefix: 'MH-CSN' },
  { code: 'SOL', name: 'Solapur City & District Police', station: 'Solapur Police Control Room', prefix: 'MH-SOL' },
  { code: 'KOL', name: 'Kolhapur District Police', station: 'Kolhapur District CAD Desk', prefix: 'MH-KOL' },
  { code: 'AMR', name: 'Amravati City & District Police', station: 'Amravati Regional Dispatch Center', prefix: 'MH-AMR' },
  { code: 'NAN', name: 'Nanded Range Police', station: 'Nanded Range Police Control Desk', prefix: 'MH-NAN' },
  { code: 'SAT', name: 'Satara District Police', station: 'Satara District Police Dispatch', prefix: 'MH-SAT' },
  { code: 'STATE_HQ', name: 'Maharashtra State Police Operations HQ (Super Admin)', station: 'Maharashtra State Police Headquarters (Apex Command)', prefix: 'MH-STATE-HQ' },
];

export const MAHARASHTRA_POLICE_RANKS = [
  {
    title: 'Police Sub-Inspector (PSI)',
    badgeLabel: 'PSI',
    isSenior: false,
    roleDesc: '🚨 Field Patrol & First Responder: Dispatches PCR vans, responds to citizen SOS alarms, and conducts ground verification.',
  },
  {
    title: 'Assistant Police Inspector (API)',
    badgeLabel: 'API',
    isSenior: false,
    roleDesc: '⚡ Emergency Dispatcher & Crime Unit: Evaluates AI neighborhood risk scores, coordinates tactical patrol units, and interviews victims.',
  },
  {
    title: 'Police Inspector (PI)',
    badgeLabel: 'PI',
    isSenior: false,
    roleDesc: '🏛️ Station House Officer (SHO) & CAD Lead: Controls city police station dispatch queue, confirms emergencies, and authorizes case closure.',
  },
  {
    title: 'Assistant Commissioner of Police (ACP / DySP)',
    badgeLabel: 'ACP',
    isSenior: false,
    roleDesc: '🛡️ Sub-Divisional Operations Commander: Supervises precinct stations, handles critical escalations, and audits legal logs.',
  },
  {
    title: 'Deputy Commissioner of Police (DCP / SP)',
    badgeLabel: 'DCP',
    isSenior: false,
    roleDesc: '⭐ District Police Chief: Full jurisdictional command over city district CAD network and tactical emergency deployment.',
  },
  {
    title: 'Additional Commissioner of Police (Addl. CP / DIG)',
    badgeLabel: 'DIG',
    isSenior: true,
    roleDesc: '🎖️ Regional Range Commander: High-level tactical authority with multi-zone dispatch override clearance.',
  },
  {
    title: 'Joint Commissioner of Police (Jt. CP / ADGP)',
    badgeLabel: 'ADGP',
    isSenior: true,
    roleDesc: '🌟 State Operations Director: Direct state-wide operational oversight of Emergency 112 CAD network across Maharashtra.',
  },
  {
    title: 'Director General of Police (DGP / CP)',
    badgeLabel: 'DGP',
    isSenior: true,
    roleDesc: '👑 Apex State Command: Unrestricted state-wide administrative and operational authority across all Maharashtra districts.',
  },
];

export default function OfficerEnrollment({ onBackToLogin, authToken }) {
  const [fullName, setFullName] = useState('');
  const [districtCode, setDistrictCode] = useState('PUN');
  const [rank, setRank] = useState('Police Inspector (PI)');
  const [badgeId, setBadgeId] = useState('');
  const [stationName, setStationName] = useState('Pimpri-Chinchwad CAD Control Desk');
  const [passcode, setPasscode] = useState('');

  const [cameraActive, setCameraActive] = useState(false);
  const [capturedPhoto, setCapturedPhoto] = useState(null);
  const [cameraError, setCameraError] = useState('');

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [successData, setSuccessData] = useState(null);
  const [errorMessage, setErrorMessage] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const currentRankObj = MAHARASHTRA_POLICE_RANKS.find(r => r.title === rank) || MAHARASHTRA_POLICE_RANKS[2];

  const fetchNextBadge = async (code) => {
    try {
      const res = await fetch(`${API_BASE}/biometric/next-badge/?district=${code}`);
      const data = await res.json();
      if (data.next_badge_id) {
        setBadgeId(data.next_badge_id);
      }
    } catch (err) {
      console.warn('Auto-badge fetch error:', err);
    }
  };

  useEffect(() => {
    startCamera();
    fetchNextBadge(districtCode);
    return () => stopCamera();
  }, []);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(e => console.warn('Video auto-play warning:', e));
    }
  }, [cameraActive]);

  const startCamera = async () => {
    setCameraError('');
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        } catch (constraintErr) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          });
        }
        streamRef.current = stream;
        setCameraActive(true);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          try {
            await videoRef.current.play();
          } catch (e) {
            console.warn('Play error:', e);
          }
        }
      } else {
        setCameraError('Live webcam is unavailable in this browser.');
      }
    } catch (err) {
      console.warn('Webcam permission error:', err);
      if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
        setCameraError('Camera permission denied. Allow browser camera access to capture live biometrics.');
      } else {
        setCameraError('Camera unavailable or disabled by hardware switch. Enable webcam to enroll.');
      }
      setCameraActive(false);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const captureFromVideo = () => {
    const vid = videoRef.current;
    if (!vid || !cameraActive || !vid.videoWidth || !vid.videoHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.90);
  };

  const captureSnapshot = () => {
    const dataUrl = captureFromVideo();
    if (dataUrl) {
      setCapturedPhoto(dataUrl);
      setCameraError('');
      setErrorMessage('');
    } else {
      setCameraError('Live webcam stream is not ready yet. Ensure camera is enabled and visible.');
    }
  };

  const handleDistrictChange = (code) => {
    setDistrictCode(code);
    const targetDistrict = MAHARASHTRA_DISTRICTS.find(d => d.code === code);
    if (targetDistrict) {
      setStationName(targetDistrict.station);
    }
    fetchNextBadge(code);
  };

  const handleSubmitEnrollment = async (e) => {
    e.preventDefault();
    if (!fullName.trim() || !badgeId.trim()) {
      setErrorMessage('Please enter Officer Full Name and Badge ID.');
      return;
    }
    if (!passcode.trim() || passcode.trim().length < 4) {
      setErrorMessage('Security PIN / Passcode must be at least 4 characters.');
      return;
    }

    let photoToSubmit = capturedPhoto;
    if (!photoToSubmit) {
      photoToSubmit = captureFromVideo();
      if (photoToSubmit) {
        setCapturedPhoto(photoToSubmit);
      }
    }

    if (!photoToSubmit) {
      setErrorMessage('Biometric Requirement: Activate live camera, align your face inside the oval, and click "Capture Live Face Snapshot".');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage('');
    setSuccessData(null);

    try {
      const res = await fetch(`${API_BASE}/biometric/enroll/`, {
        method: 'POST',
        headers: authHeaders(authToken, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          badge_id: badgeId.trim().toUpperCase(),
          full_name: fullName.trim(),
          rank,
          district_code: districtCode,
          station_name: stationName.trim(),
          photo_url: photoToSubmit,
          passcode: passcode.trim(),
        }),
      });

      const data = await res.json();
      if (res.ok) {
        setSuccessData(data.profile);
      } else {
        setErrorMessage(data.error || 'Failed to enroll officer into biometric database.');
      }
    } catch (err) {
      setErrorMessage('Could not connect to SafeZone Biometric Database Gateway.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="enrollment-page-wrapper">
      <div className="enrollment-container">
        <div className="enrollment-topbar">
          <button type="button" className="btn-back" onClick={onBackToLogin}>
            <ArrowLeft size={16} /> Back to Police CAD Login
          </button>
          <div className="gov-seal-title">
            <ShieldCheck size={28} className="seal-icon" />
            <div>
              <h1>MAHARASHTRA POLICE DEPARTMENT</h1>
              <span>OFFICER BIOMETRIC ENROLLMENT & CREDENTIAL REGISTRATION</span>
            </div>
          </div>
        </div>

        {errorMessage && (
          <div className="enrollment-error-banner">
            <AlertTriangle size={18} />
            <span>{errorMessage}</span>
          </div>
        )}

        {successData && (
          <div className="enrollment-success-card">
            <CheckCircle2 size={36} color="#10b981" />
            <div className="success-card-text">
              <h3>OFFICER BIOMETRIC PROFILE ENROLLED!</h3>
              <p>
                Officer <strong>{successData.full_name}</strong> [{successData.badge_id}] is now registered as{' '}
                <strong>{successData.rank}</strong> in{' '}
                <strong>{successData.district_name || successData.district_code}</strong>.
              </p>
              <span className="hash-pill">Biometric Signature: {successData.facial_signature}</span>
            </div>
            <button type="button" className="btn-proceed-login" onClick={onBackToLogin}>
              ➔ Proceed to CAD Login & Scan Face as {successData.full_name}
            </button>
          </div>
        )}

        <div className="enrollment-grid-layout">
          <div className="face-capture-card">
            <div className="card-header">
              <Camera size={18} color="#00d2ff" />
              <h3>Optical Face Capture</h3>
            </div>
            <p className="card-sub">Align face inside the oval frame and capture live reference biometric vector.</p>

            <div className="camera-viewfinder-box">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="webcam-stream"
                style={{ display: cameraActive ? 'block' : 'none' }}
              />

              {!cameraActive && (
                <div className="camera-placeholder">
                  <Camera size={44} color="#64748b" />
                  <span>Optical Sensor Ready</span>
                  <button type="button" className="btn-enable-cam" onClick={startCamera}>
                    🎥 Activate Live Camera
                  </button>
                  {cameraError && <p className="cam-error-text">{cameraError}</p>}
                </div>
              )}

              <div className="face-oval-guide">
                <div className="oval-border"></div>
              </div>

              {capturedPhoto && (
                <div className="captured-preview-badge">
                  <img src={capturedPhoto} alt="Snapshot Preview" />
                  <span>✅ Face Snapshot Locked</span>
                </div>
              )}
            </div>

            <div className="capture-controls">
              <button type="button" className="btn-capture-snapshot" onClick={captureSnapshot}>
                {capturedPhoto ? '🔄 Retake Live Face Snapshot' : '📸 Capture Live Face Snapshot'}
              </button>
              <div className="live-camera-guarantee">
                🛡️ Live Camera Capture Only • Eye-Aligned Optical Face Vector Extraction
              </div>
            </div>
          </div>

          <div className="officer-form-card">
            <div className="card-header">
              <UserCheck size={18} color="#00d2ff" />
              <h3>Officer Identity & Jurisdictional Role</h3>
            </div>
            <p className="card-sub">Assign officer designated Maharashtra district CAD desk, official rank, and security credentials.</p>

            <form onSubmit={handleSubmitEnrollment} className="enrollment-form">
              <div className="form-row">
                <div className="form-group">
                  <label>Officer Full Name *</label>
                  <input
                    type="text"
                    placeholder="e.g. Atharva Kesare"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    required
                  />
                </div>
                <div className="form-group">
                  <div className="label-with-action">
                    <label>Badge ID / Access Code *</label>
                    <button
                      type="button"
                      className="btn-auto-badge"
                      onClick={() => fetchNextBadge(districtCode)}
                      title="Generate next sequential badge for this district"
                    >
                      <RefreshCw size={11} /> Auto-Generate
                    </button>
                  </div>
                  <div className="badge-input-box">
                    <input
                      type="text"
                      placeholder="e.g. MH-PUN-306"
                      value={badgeId}
                      onChange={(e) => setBadgeId(e.target.value)}
                      required
                    />
                    <span className="badge-unique-tag">Unique ID</span>
                  </div>
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Assigned Jurisdiction (Maharashtra District) *</label>
                  <select value={districtCode} onChange={(e) => handleDistrictChange(e.target.value)}>
                    {MAHARASHTRA_DISTRICTS.map((d) => (
                      <option key={d.code} value={d.code}>
                        {d.code === 'STATE_HQ' ? `⭐ ${d.name}` : `📍 ${d.name} (${d.code})`}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label>Official Police Rank / Designation *</label>
                  <select value={rank} onChange={(e) => setRank(e.target.value)}>
                    {MAHARASHTRA_POLICE_RANKS.map((r) => (
                      <option key={r.title} value={r.title}>{r.title}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="rank-description-box">
                <div className="rank-desc-header">
                  <Award size={14} color="#00d2ff" />
                  <strong>Position Scope & CAD Authority:</strong>
                </div>
                <p className="rank-desc-text">{currentRankObj.roleDesc}</p>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label>Assigned Police Station / CAD Control Desk</label>
                  <input
                    type="text"
                    value={stationName}
                    onChange={(e) => setStationName(e.target.value)}
                  />
                </div>
                <div className="form-group">
                  <label>Tactical Security PIN / Passcode *</label>
                  <input
                    type="password"
                    placeholder="Set confidential PIN (min 4 chars)"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    minLength={4}
                    required
                  />
                </div>
              </div>

              <div className="clearance-notice-box">
                <span className="notice-title">🔒 Multi-Tenant CAD Jurisdictional Geofence:</span>
                <p>
                  {currentRankObj.isSenior || districtCode === 'STATE_HQ'
                    ? '⭐ Senior Officer Clearance: Granted statewide supervisory access across all Maharashtra CAD divisions.'
                    : `🔒 Locked Access: Officer will be strictly isolated to ${districtCode} CAD Queue and cannot view other cities' incidents.`}
                </p>
              </div>

              <button type="submit" className="btn-submit-enrollment" disabled={isSubmitting}>
                {isSubmitting ? (
                  <>
                    <RefreshCw size={18} className="spin-icon" />
                    EXTRACTING OPTICAL BIOMETRIC VECTOR & SAVING...
                  </>
                ) : (
                  <>
                    <Sparkles size={18} />
                    🧬 ENROLL OFFICER BIOMETRICS & SAVE TO DATABASE
                  </>
                )}
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
