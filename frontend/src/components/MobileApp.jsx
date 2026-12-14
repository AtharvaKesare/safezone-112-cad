import React, { useState, useEffect } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Circle } from 'react-leaflet';
import { AlertTriangle, ShieldCheck, Navigation, CheckCircle, Smartphone, Volume2, ShieldAlert } from 'lucide-react';
import './MobileApp.css';

const API_BASE = 'http://localhost:8000/api';

export default function MobileApp() {
  const [location, setLocation] = useState({ lat: 18.6298, lng: 73.7997 });
  const [sosStatus, setSosStatus] = useState(null);
  const [safetyZones, setSafetyZones] = useState([]);
  const [safeWalkActive, setSafeWalkActive] = useState(false);
  const [userName, setUserName] = useState('Pooja Sharma');
  const [phone, setPhone] = useState('+91 98765 43210');
  const [shakeSimulation, setShakeSimulation] = useState(false);

  useEffect(() => {
    fetchSafetyZones();
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (pos) => setLocation({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        (err) => console.log('Location default to college area', err)
      );
    }

    // Physical Device Motion (Accelerometer Shake Detection)
    let lastX, lastY, lastZ;
    let lastUpdate = 0;
    const SHAKE_THRESHOLD = 15;

    const handleMotion = (event) => {
      const current = event.accelerationIncludingGravity;
      if (!current) return;
      const curTime = Date.now();
      if ((curTime - lastUpdate) > 100) {
        const diffTime = curTime - lastUpdate;
        lastUpdate = curTime;
        const speed = Math.abs(current.x + current.y + current.z - lastX - lastY - lastZ) / diffTime * 10000;
        if (speed > SHAKE_THRESHOLD) {
          triggerSOS('Physical Device Shake');
        }
        lastX = current.x;
        lastY = current.y;
        lastZ = current.z;
      }
    };

    if (window.DeviceMotionEvent) {
      window.addEventListener('devicemotion', handleMotion, false);
    }
    return () => {
      if (window.DeviceMotionEvent) {
        window.removeEventListener('devicemotion', handleMotion, false);
      }
    };
  }, []);

  const fetchSafetyZones = async () => {
    try {
      const res = await fetch(`${API_BASE}/safety-zones/`);
      const data = await res.json();
      setSafetyZones(data);
    } catch (e) {
      console.error(e);
    }
  };

  const triggerSOS = async (method = 'Button Press') => {
    setSosStatus('SENDING...');
    try {
      const res = await fetch(`${API_BASE}/sos/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_name: userName,
          phone_number: phone,
          latitude: location.lat,
          longitude: location.lng,
          trigger_method: method,
          status: 'PENDING'
        })
      });
      if (res.ok) {
        setSosStatus('ALERT_SENT');
      } else {
        setSosStatus('ERROR');
      }
    } catch (e) {
      setSosStatus('ERROR');
    }
  };

  return (
    <div className="mobile-page-wrapper">
      <div className="phone-mockup">
        {/* Notch / Status Bar */}
        <div className="phone-notch">
          <span className="notch-time">10:45</span>
          <div className="notch-speaker"></div>
          <span className="notch-icons">5G 100%</span>
        </div>

        {/* Header */}
        <div className="phone-header">
          <div className="user-meta">
            <span className="greeting">SafeZone Mobile</span>
            <h2>{userName}</h2>
            <span className="user-phone">{phone}</span>
          </div>
          <div className="status-pill safe">
            <ShieldCheck size={16} /> Active Protection
          </div>
        </div>

        {/* Live Safety Map */}
        <div className="phone-map-container">
          <MapContainer center={[location.lat, location.lng]} zoom={14} style={{ height: '100%', width: '100%' }}>
            <TileLayer url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <Marker position={[location.lat, location.lng]}>
              <Popup><strong>You are here</strong><br/>GPS: {location.lat.toFixed(4)}, {location.lng.toFixed(4)}</Popup>
            </Marker>
            {safetyZones.map(zone => (
              <Circle 
                key={zone.id}
                center={[zone.latitude, zone.longitude]}
                radius={zone.radius_meters || 500}
                pathOptions={{
                  color: zone.safety_level === 'SAFE' ? '#2ecc71' : zone.safety_level === 'MODERATE' ? '#f39c12' : '#e74c3c',
                  fillOpacity: 0.25
                }}
              />
            ))}
          </MapContainer>
        </div>

        {/* Feature 1: Safe Walk Tracking */}
        <div className="action-card">
          <div className="card-left">
            <Navigation className="action-icon" size={20} />
            <div>
              <div className="card-title">Safe Walk Routine</div>
              <div className="card-desc">Auto-alerts police if stopped over 3 mins</div>
            </div>
          </div>
          <button 
            className={`btn-pill ${safeWalkActive ? 'active' : ''}`}
            onClick={() => setSafeWalkActive(!safeWalkActive)}
          >
            {safeWalkActive ? 'Active' : 'Start'}
          </button>
        </div>

        {/* Feature 2: Shake Detection & Simulation */}
        <div className="action-card">
          <div className="card-left">
            <Smartphone className="action-icon" size={20} />
            <div>
              <div className="card-title">Shake Detection</div>
              <div className="card-desc">Shake phone vigorously in danger</div>
            </div>
          </div>
          <button 
            className="btn-pill shake-test-btn"
            onClick={() => {
              setShakeSimulation(true);
              triggerSOS('Simulated Phone Shake (Accelerometer)');
              setTimeout(() => setShakeSimulation(false), 2000);
            }}
          >
            {shakeSimulation ? '⚡ Shaking...' : 'Simulate Shake'}
          </button>
        </div>

        {/* Feature 3: Big Red Emergency SOS Button */}
        <div className="sos-container">
          <button 
            className="sos-button"
            onClick={() => triggerSOS('Manual SOS Button')}
          >
            <ShieldAlert size={48} />
            <span className="sos-label">EMERGENCY SOS</span>
            <span className="sos-sublabel">TRANSMIT GPS TO POLICE</span>
          </button>
        </div>

        {/* Confirmation banner */}
        {sosStatus === 'ALERT_SENT' && (
          <div className="emergency-banner">
            <CheckCircle size={22} />
            <div>
              <strong>SOS Dispatched!</strong>
              <p>Your coordinates sent to Central Control Room. Staff is initiating verification protocol.</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
