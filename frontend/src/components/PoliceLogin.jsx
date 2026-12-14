import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldCheck,
  Lock,
  UserCheck,
  AlertTriangle,
  Camera,
  Scan,
  CheckCircle2,
  RefreshCw,
  KeyRound,
  UserPlus
} from 'lucide-react';
import { API_BASE } from '../config';
import './PoliceLogin.css';

export default function PoliceLogin({ onLoginSuccess, onOpenEnrollment }) {
  const [authMode, setAuthMode] = useState('BIOMETRIC'); // 'BIOMETRIC' | 'BADGE_CODE'

  // Biometric Optical Scanning State
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [scanStep, setScanStep] = useState('');
  const [scanSuccess, setScanSuccess] = useState(null);

  // Badge Passcode State
  const [badgeId, setBadgeId] = useState('');
  const [password, setPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const videoRef = useRef(null);
  const streamRef = useRef(null);

  useEffect(() => {
    if (authMode === 'BIOMETRIC') {
      startCamera();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [authMode]);

  useEffect(() => {
    if (cameraActive && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
      videoRef.current.play().catch(e => console.warn('Video play warning:', e));
    }
  }, [cameraActive, authMode]);

  const startCamera = async () => {
    setCameraError('');
    try {
      if (navigator.mediaDevices && navigator.mediaDevices.getUserMedia) {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true });
        } catch (constraintErr) {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' }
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
        setCameraError('Webcam unavailable on this browser.');
      }
    } catch (err) {
      console.warn('Webcam permission error:', err);
      setCameraError('Camera access blocked or hardware camera switch turned off.');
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

  const captureSingleFrame = () => {
    const vid = videoRef.current;
    if (!vid || !vid.videoWidth || !vid.videoHeight) return null;
    const canvas = document.createElement('canvas');
    canvas.width = vid.videoWidth;
    canvas.height = vid.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.90);
  };

  // Multi-frame optical burst capture for passive liveness & biometric match
  const handleAutoBiometricScan = async () => {
    setIsScanning(true);
    setErrorMessage('');
    setScanSuccess(null);

    if (!videoRef.current || !cameraActive || !videoRef.current.videoWidth) {
      setErrorMessage('Optical Sensor Not Ready: Click "Activate Live Camera Feed" and ensure live video is visible.');
      setIsScanning(false);
      return;
    }

    const burstFrames = [];
    setScanStep('1/4 🎯 Capturing Multi-Frame Optical Burst for Liveness Check...');
    const f1 = captureSingleFrame();
    if (f1) burstFrames.push(f1);
    await new Promise(r => setTimeout(r, 340));

    const f2 = captureSingleFrame();
    if (f2) burstFrames.push(f2);
    setScanStep('2/4 🧬 Aligning Eye Geometry & Extracting HOG/ZNCC Biometrics...');
    await new Promise(r => setTimeout(r, 340));

    const f3 = captureSingleFrame();
    if (f3) burstFrames.push(f3);
    setScanStep('3/4 🔍 Verifying Against Enrolled Maharashtra Police Registry...');
    await new Promise(r => setTimeout(r, 340));

    const f4 = captureSingleFrame();
    if (f4) burstFrames.push(f4);

    if (burstFrames.length === 0) {
      setErrorMessage('Camera Error: Failed to capture valid optical frames from webcam.');
      setIsScanning(false);
      setScanStep('');
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/auth/biometric-login/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          frames: burstFrames,
          captured_frame: burstFrames[0],
        }),
      });

      const data = await res.json();
      if (res.ok && data.token) {
        setScanStep(`4/4 ✅ MATCH CONFIRMED (${data.biometric_verification?.confidence_score || 'Verified'}): ${data.full_name} [${data.officer?.badge_id}]`);
        setScanSuccess(data);
        await new Promise(r => setTimeout(r, 850));

        localStorage.setItem('safezone_officer', JSON.stringify(data));
        stopCamera();
        onLoginSuccess(data);
      } else {
        setErrorMessage(data.error || 'Biometric verification failed: Face not recognized in registry.');
        setIsScanning(false);
        setScanStep('');
      }
    } catch (err) {
      setErrorMessage('Could not connect to SafeZone Biometric Gateway. Ensure backend server is running.');
      setIsScanning(false);
      setScanStep('');
    }
  };

  const handleBadgeLogin = async (e) => {
    e.preventDefault();
    if (!badgeId.trim() || !password.trim()) {
      setErrorMessage('Please enter both Officer Badge ID / Full Name and Security Passcode.');
      return;
    }

    setLoading(true);
    setErrorMessage('');

    try {
      const res = await fetch(`${API_BASE}/auth/police-login/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          badge_id: badgeId.trim(),
          password: password,
        }),
      });

      const data = await res.json();
      if (res.ok && data.token) {
        localStorage.setItem('safezone_officer', JSON.stringify(data));
        onLoginSuccess(data);
      } else {
        setErrorMessage(data.error || 'Access Denied: Invalid Badge ID / Officer Name or Passcode.');
      }
    } catch (err) {
      setErrorMessage('Could not connect to SafeZone Authentication Gateway.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-portal-wrapper">
      <div className="login-panel">
        <div className="login-badge-header">
          <div className="emblem-wrapper">
            <ShieldCheck size={44} className="emblem-icon" />
          </div>
          <h1>POLICE COMMAND & CONTROL DESK</h1>
          <span className="gov-subtitle">MAHARASHTRA STATE POLICE • EMERGENCY 112 CAD NETWORK</span>
        </div>

        <div className="auth-mode-switch">
          <button
            type="button"
            className={`mode-tab ${authMode === 'BIOMETRIC' ? 'active' : ''}`}
            onClick={() => { setErrorMessage(''); setAuthMode('BIOMETRIC'); }}
          >
            <Camera size={16} /> AI Biometric Face Recognition
          </button>
          <button
            type="button"
            className={`mode-tab ${authMode === 'BADGE_CODE' ? 'active' : ''}`}
            onClick={() => { setErrorMessage(''); setAuthMode('BADGE_CODE'); }}
          >
            <KeyRound size={16} /> Badge ID & Passcode
          </button>
        </div>

        {errorMessage && (
          <div className="login-error-banner">
            <AlertTriangle size={18} />
            <span>{errorMessage}</span>
          </div>
        )}

        {authMode === 'BIOMETRIC' ? (
          <div className="biometric-login-box">
            <div className={`camera-hud-container ${isScanning ? 'scanning-active' : ''}`}>
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                className="camera-video-feed"
                style={{ display: cameraActive ? 'block' : 'none' }}
              />

              {!cameraActive && (
                <div className="virtual-scanner-feed">
                  <div className="hologram-face-silhouette">
                    <Scan size={64} className="pulse-icon" />
                  </div>
                  <span className="virtual-feed-tag">OPTICAL BIOMETRIC SENSOR READY</span>
                  <button type="button" className="btn-activate-cam-hud" onClick={startCamera}>
                    🎥 Activate Live Camera Feed
                  </button>
                  {cameraError && <span className="cam-error-hud">{cameraError}</span>}
                </div>
              )}

              <div className="hud-reticle">
                <div className="reticle-corner top-left"></div>
                <div className="reticle-corner top-right"></div>
                <div className="reticle-corner bottom-left"></div>
                <div className="reticle-corner bottom-right"></div>
                <div className="center-target-ring"></div>
              </div>

              {isScanning && <div className="scanning-laser-beam"></div>}

              {scanSuccess && (
                <div className="scan-success-overlay">
                  <CheckCircle2 size={54} color="#10b981" />
                  <span className="success-tag">OFFICER IDENTIFIED</span>
                  <span className="success-name">{scanSuccess.full_name}</span>
                  <span className="success-jurisdiction">📍 {scanSuccess.jurisdiction}</span>
                  <span className="success-badge">Rank: {scanSuccess.officer?.rank || 'Verified'}</span>
                </div>
              )}
            </div>

            <div className="biometric-telemetry">
              {isScanning ? (
                <span className="telemetry-live blink">{scanStep}</span>
              ) : (
                <span className="telemetry-idle">
                  {cameraActive
                    ? '🟢 Live Optical Sensor Online • Hold Steady Inside Reticle to Scan'
                    : '⚠️ Optical Sensor Standby • Allow Webcam Access Above'}
                </span>
              )}
            </div>

            <button
              type="button"
              className="btn-face-scan"
              onClick={handleAutoBiometricScan}
              disabled={isScanning}
            >
              {isScanning ? (
                <>
                  <RefreshCw size={18} className="spin-icon" />
                  RUNNING MULTI-FRAME LIVENESS & BIOMETRIC MATCH...
                </>
              ) : (
                <>
                  <Scan size={18} />
                  ⚡ SCAN FACE & AUTO-AUTHENTICATE JURISDICTION
                </>
              )}
            </button>

            <div className="enrollment-portal-link-box">
              <span className="enrollment-portal-hint">HR Administration & New Officer Registration:</span>
              <button
                type="button"
                className="btn-open-enrollment-portal"
                onClick={onOpenEnrollment}
              >
                <UserPlus size={16} /> Open Biometric Officer Enrollment Station ➔
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleBadgeLogin} className="login-form">
            <div className="form-group">
              <label>OFFICER BADGE ID OR REGISTERED FULL NAME</label>
              <div className="input-with-icon">
                <UserCheck size={18} className="input-icon" />
                <input
                  type="text"
                  placeholder="e.g. MH-PUN-019 or Atharva Kesare"
                  value={badgeId}
                  onChange={(e) => setBadgeId(e.target.value)}
                  autoFocus
                  required
                />
              </div>
            </div>

            <div className="form-group">
              <label>TACTICAL SECURITY PIN / PASSCODE</label>
              <div className="input-with-icon">
                <Lock size={18} className="input-icon" />
                <input
                  type="password"
                  placeholder="Enter your confidential security passcode"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
            </div>

            <button type="submit" className="btn-login-submit" disabled={loading}>
              {loading ? 'AUTHENTICATING DISPATCH ACCESS...' : 'SECURE CAD LOGIN'}
            </button>
          </form>
        )}

        <div className="login-footer-security">
          🔒 Zero-Trust AI Biometric Gate • Signed Token Auth & Multi-Tenant CAD Enforcement
        </div>
      </div>
    </div>
  );
}
