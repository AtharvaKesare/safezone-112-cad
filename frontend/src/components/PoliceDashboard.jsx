import React, { useState, useEffect, useRef } from 'react';
import {
  ShieldAlert,
  PhoneCall,
  CheckCircle,
  AlertTriangle,
  Car,
  BrainCircuit,
  Maximize2,
  Minimize2,
  History,
  Building,
  ShieldCheck,
  LogOut,
  Crosshair,
  Zap,
  FileText,
  Volume2,
  Printer,
  Send,
  X
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { API_BASE, authHeaders } from '../config';
import './PoliceDashboard.css';

delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon-2x.png',
  iconUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-icon.png',
  shadowUrl: 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.7.1/images/marker-shadow.png',
});

export const MAHARASHTRA_COORDS = {
  PUN: { lat: 18.5204, lng: 73.8567, zoom: 12, name: 'Pune & PCMC' },
  MUM: { lat: 18.9220, lng: 72.8347, zoom: 12, name: 'Mumbai City & Suburban' },
  THN: { lat: 19.2183, lng: 72.9781, zoom: 12, name: 'Thane & Navi Mumbai' },
  NSK: { lat: 19.9975, lng: 73.7898, zoom: 12, name: 'Nashik City & Rural' },
  NGP: { lat: 21.1458, lng: 79.0882, zoom: 12, name: 'Nagpur Commissionerate' },
  CSN: { lat: 19.8762, lng: 75.3433, zoom: 12, name: 'Chh. Sambhajinagar (Aurangabad)' },
  SOL: { lat: 17.6599, lng: 75.9064, zoom: 12, name: 'Solapur District' },
  KOL: { lat: 16.7050, lng: 74.2433, zoom: 12, name: 'Kolhapur District' },
  AMR: { lat: 20.9320, lng: 77.7523, zoom: 12, name: 'Amravati District' },
  NAN: { lat: 19.1383, lng: 77.3210, zoom: 12, name: 'Nanded Range' },
  SAT: { lat: 17.6805, lng: 74.0183, zoom: 12, name: 'Satara District' },
  ALL: { lat: 19.2000, lng: 75.0000, zoom: 7, name: 'All Maharashtra Districts (State HQ)' },
  STATE_HQ: { lat: 19.2000, lng: 75.0000, zoom: 7, name: 'Maharashtra State HQ' }
};

function formatDateTime(iso) {
  if (!iso) return 'N/A';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function createStatusMarkerIcon(status, isSelected) {
  const palette = {
    PENDING: '#ef4444',
    CALLING: '#f59e0b',
    CONFIRMED_DISPATCH: '#3b82f6',
    FALSE_ALARM: '#64748b',
    RESOLVED: '#10b981',
  };
  const color = palette[status] || '#ef4444';
  const size = isSelected ? 22 : 16;
  const ring = status === 'PENDING' || status === 'CALLING' ? 'marker-pin-pulse' : '';
  return L.divIcon({
    className: 'custom-cad-marker',
    html: `<div class="cad-pin ${ring}" style="width:${size}px;height:${size}px;background:${color};border:${isSelected ? '3px solid #ffffff' : '2px solid #070e19'};box-shadow:0 0 ${isSelected ? '16px' : '8px'} ${color};"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function MapController({ navEvent, isMapExpanded }) {
  const map = useMap();

  useEffect(() => {
    map.invalidateSize();
    const t1 = setTimeout(() => map.invalidateSize(), 150);
    const t2 = setTimeout(() => map.invalidateSize(), 400);
    const handleResize = () => map.invalidateSize();
    window.addEventListener('resize', handleResize);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', handleResize);
    };
  }, [map, isMapExpanded]);

  useEffect(() => {
    if (navEvent && navEvent.lat && navEvent.lng) {
      map.flyTo([navEvent.lat, navEvent.lng], navEvent.zoom || 14, { duration: 1.0 });
    }
  }, [navEvent, map]);

  return null;
}

export default function PoliceDashboard({ officerData, onLogout }) {
  const officer = officerData?.officer || {};
  const token = officerData?.token || '';
  const isStateAdmin = Boolean(officer?.is_state_admin || officerData?.is_senior_officer);

  const [alerts, setAlerts] = useState([]);
  const [selectedAlert, setSelectedAlert] = useState(null);
  const [safetyZones, setSafetyZones] = useState([]);
  const [aiRiskPrediction, setAiRiskPrediction] = useState(null);
  const [aiRiskParams, setAiRiskParams] = useState(null);
  const [isMapExpanded, setIsMapExpanded] = useState(false);
  const [officerNotes, setOfficerNotes] = useState('');

  const userInspectedAlertIdRef = useRef(null);
  const highestAlertIdSeenRef = useRef(0);
  const activeDistrictSeqRef = useRef(0);
  const [incomingAlertBanner, setIncomingAlertBanner] = useState(null);

  const [activeCallModal, setActiveCallModal] = useState(false);
  const [callTimer, setCallTimer] = useState(0);
  const [callStatus, setCallStatus] = useState('DIALING');
  const [showFirModal, setShowFirModal] = useState(false);
  const [firRemarks, setFirRemarks] = useState('');
  const [sendingFir, setSendingFir] = useState(false);
  const [firFeedback, setFirFeedback] = useState(null);
  const [navEvent, setNavEvent] = useState(null);

  const [selectedDistrict, setSelectedDistrict] = useState(
    isStateAdmin ? 'ALL' : (officer?.district_code || 'PUN')
  );

  const initialCenter = (officer?.center_lat && officer?.center_lng)
    ? [officer.center_lat, officer.center_lng]
    : [18.5204, 73.8567];

  useEffect(() => {
    const seq = ++activeDistrictSeqRef.current;
    highestAlertIdSeenRef.current = 0;
    fetchAlerts(true, selectedDistrict, seq);
    fetchSafetyZones(selectedDistrict, seq);

    const interval = setInterval(() => {
      fetchAlerts(false, selectedDistrict, seq);
    }, 3000);
    return () => clearInterval(interval);
  }, [selectedDistrict]);

  useEffect(() => {
    if (selectedAlert) {
      fetchAiRisk(selectedAlert);
    } else {
      setAiRiskPrediction(null);
      setAiRiskParams(null);
    }
  }, [selectedAlert?.id]);

  useEffect(() => {
    let timer;
    if (activeCallModal && callStatus === 'CONNECTED') {
      timer = setInterval(() => setCallTimer(prev => prev + 1), 1000);
    }
    return () => clearInterval(timer);
  }, [activeCallModal, callStatus]);

  const fetchAlerts = async (isFirstLoad = false, targetDistrict = selectedDistrict, seq = activeDistrictSeqRef.current) => {
    try {
      const url = (targetDistrict === 'ALL' || targetDistrict === 'STATE_HQ')
        ? `${API_BASE}/sos/`
        : `${API_BASE}/sos/?district=${targetDistrict}`;

      const res = await fetch(url, { headers: authHeaders(token) });
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      if (seq !== activeDistrictSeqRef.current) return;

      const statusWeight = { PENDING: 0, CALLING: 1, CONFIRMED_DISPATCH: 2, FALSE_ALARM: 3, RESOLVED: 4 };
      const sorted = [...data].sort((a, b) => {
        const diff = (statusWeight[a.status] ?? 9) - (statusWeight[b.status] ?? 9);
        if (diff !== 0) return diff;
        return new Date(b.created_at) - new Date(a.created_at);
      });
      setAlerts(sorted);

      const maxIdInResponse = sorted.reduce((max, a) => (a.id > max ? a.id : max), 0);
      if (highestAlertIdSeenRef.current > 0 && maxIdInResponse > highestAlertIdSeenRef.current) {
        const brandNewAlert = sorted.find(
          a => a.id > highestAlertIdSeenRef.current && (a.status === 'PENDING' || a.status === 'CALLING')
        );
        if (brandNewAlert) {
          setIncomingAlertBanner(brandNewAlert);
          setTimeout(() => setIncomingAlertBanner(null), 8000);
          if (!userInspectedAlertIdRef.current) {
            setSelectedAlert(brandNewAlert);
            setNavEvent({ lat: brandNewAlert.latitude, lng: brandNewAlert.longitude, zoom: 15, id: Date.now() });
          }
        }
      }
      highestAlertIdSeenRef.current = Math.max(highestAlertIdSeenRef.current, maxIdInResponse);

      if (isFirstLoad) {
        const activeOne = sorted.find(a => a.status === 'PENDING' || a.status === 'CALLING') || sorted[0] || null;
        setSelectedAlert(activeOne);
        userInspectedAlertIdRef.current = activeOne?.id || null;

        if (activeOne) {
          setNavEvent({ lat: activeOne.latitude, lng: activeOne.longitude, zoom: 14, id: Date.now() });
        } else {
          const coords = MAHARASHTRA_COORDS[targetDistrict] || MAHARASHTRA_COORDS.ALL;
          setNavEvent({ lat: coords.lat, lng: coords.lng, zoom: coords.zoom || 12, id: Date.now() });
        }
      } else {
        setSelectedAlert(prevSelected => {
          if (userInspectedAlertIdRef.current) {
            const currentInspected = sorted.find(a => a.id === userInspectedAlertIdRef.current);
            if (currentInspected) return currentInspected;
          }
          if (!prevSelected) {
            const firstActive = sorted.find(a => a.status === 'PENDING' || a.status === 'CALLING') || sorted[0] || null;
            if (firstActive) {
              setNavEvent({ lat: firstActive.latitude, lng: firstActive.longitude, zoom: 14, id: Date.now() });
            }
            return firstActive;
          }
          if (targetDistrict !== 'ALL' && prevSelected.district_code !== targetDistrict) {
            const first = sorted.find(a => a.status === 'PENDING' || a.status === 'CALLING') || sorted[0] || null;
            if (first) {
              setNavEvent({ lat: first.latitude, lng: first.longitude, zoom: 14, id: Date.now() });
            }
            return first;
          }
          return sorted.find(a => a.id === prevSelected.id) || prevSelected;
        });
      }
    } catch (e) {
      console.error('Error fetching alerts:', e);
    }
  };

  const fetchSafetyZones = async (targetDistrict = selectedDistrict, seq = activeDistrictSeqRef.current) => {
    try {
      const url = (targetDistrict === 'ALL' || targetDistrict === 'STATE_HQ')
        ? `${API_BASE}/safety-zones/`
        : `${API_BASE}/safety-zones/?district=${targetDistrict}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const data = await res.json();
      if (seq === activeDistrictSeqRef.current) {
        setSafetyZones(data);
      }
    } catch (e) {
      console.error('Error fetching safety zones:', e);
    }
  };

  const fetchAiRisk = async (alert) => {
    try {
      const hour = new Date(alert.created_at).getHours();
      const res = await fetch(`${API_BASE}/predict-risk/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          latitude: alert.latitude,
          longitude: alert.longitude,
          hour,
          district_code: alert.district_code || 'PUN',
        }),
      });
      const data = await res.json();
      if (data.status === 'success') {
        setAiRiskPrediction(data.prediction);
        setAiRiskParams(data.parameters);
      }
    } catch (e) {
      console.warn('AI Risk API unavailable:', e);
    }
  };

  const updateAlertStatus = async (alertId, newStatus, actionType, defaultNotes = '') => {
    const customNote = officerNotes.trim();
    const finalNotes = customNote ? `${customNote} (${defaultNotes})` : defaultNotes;
    try {
      const res = await fetch(`${API_BASE}/sos/${alertId}/update_status/`, {
        method: 'PATCH',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          status: newStatus,
          notes: finalNotes,
          action_type: actionType,
        }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      setOfficerNotes('');
      setTimeout(() => fetchAlerts(false, selectedDistrict), 200);
    } catch (e) {
      console.error(e);
    }
  };

  const handleSelectAlert = (alert) => {
    userInspectedAlertIdRef.current = alert.id;
    setSelectedAlert(alert);
    setOfficerNotes('');
    setFirFeedback(null);
    setFirRemarks(alert.fir_remarks || '');
    setNavEvent({ lat: alert.latitude, lng: alert.longitude, zoom: 15, id: Date.now() });
  };

  const handleOpenFirModal = () => {
    setFirRemarks(selectedAlert?.fir_remarks || '');
    setFirFeedback(null);
    setShowFirModal(true);
  };

  const handleSendFirToCitizen = async () => {
    if (!selectedAlert || sendingFir) return;
    setSendingFir(true);
    setFirFeedback(null);
    try {
      const res = await fetch(`${API_BASE}/sos/${selectedAlert.id}/send_fir/`, {
        method: 'POST',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ remarks: firRemarks.trim() }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (!res.ok) {
        setFirFeedback({ type: 'error', text: data.error || 'Failed to send FIR to citizen app.' });
        return;
      }
      if (data.alert) {
        setSelectedAlert(data.alert);
        setFirRemarks(data.alert.fir_remarks || '');
      }
      setFirFeedback({
        type: 'success',
        text: data.message || 'Official FIR sent directly to citizen mobile app.',
      });
      await fetchAlerts(false, selectedDistrict);
    } catch (err) {
      setFirFeedback({ type: 'error', text: 'Network error while sending FIR to citizen app.' });
    } finally {
      setSendingFir(false);
    }
  };

  const handleDistrictDropdownChange = (dist) => {
    setSelectedDistrict(dist);
    setSelectedAlert(null);
    setAiRiskPrediction(null);
    setAiRiskParams(null);
    userInspectedAlertIdRef.current = null;
  };

  const recenterToDistrict = () => {
    const target = MAHARASHTRA_COORDS[selectedDistrict] || MAHARASHTRA_COORDS.ALL;
    setNavEvent({ lat: target.lat, lng: target.lng, zoom: target.zoom || 12, id: Date.now() });
  };

  const handleSimulateSos = async (distCode) => {
    const code = (distCode === 'ALL' || distCode === 'STATE_HQ') ? 'KOL' : distCode;
    const target = MAHARASHTRA_COORDS[code] || MAHARASHTRA_COORDS.PUN;
    const lat = target.lat + (Math.random() - 0.5) * 0.02;
    const lng = target.lng + (Math.random() - 0.5) * 0.02;

    const sampleCitizens = {
      KOL: ['Ananya Patil', 'Prerana Jadhav', 'Siddhi Shinde'],
      MUM: ['Pooja Singhania', 'Neha Sharma', 'Rhea Merchant'],
      THN: ['Swati Kadam', 'Aditi Ghorpade', 'Tanvi Sawant'],
      NSK: ['Pooja Sharma', 'Anjali Deshmukh', 'Shraddha More'],
      PUN: ['Sneha Gavandi', 'Aarohi Kulkarni', 'Tanvi Joshi'],
      NGP: ['Tanvi Deshmukh', 'Pratiksha Raut', 'Shreya Tiwari'],
      CSN: ['Meera Jadhav', 'Sayli Chavan', 'Rupali Kale'],
      SOL: ['Gauri Joshi', 'Vaishnavi Mane', 'Renuka Gaikwad'],
      AMR: ['Pooja Wankhede', 'Mrunal Deshmukh', 'Pallavi Bhoyar'],
      NAN: ['Rupali Shinde', 'Ayesha Shaikh', 'Priyanka Ingle'],
      SAT: ['Pallavi Pawar', 'Archana More', 'Kalyani Bhosale'],
    };

    const names = sampleCitizens[code] || ['Citizen in Distress'];
    const chosenName = names[Math.floor(Math.random() * names.length)];
    const chosenPhone = `+91 98${Math.floor(10000000 + Math.random() * 89999999)}`;

    try {
      const res = await fetch(`${API_BASE}/sos/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          user_name: chosenName,
          phone_number: chosenPhone,
          latitude: lat,
          longitude: lng,
          trigger_method: 'Emergency Shake Gesture (Simulated CAD Beacon)',
          notes: `Live emergency beacon simulated for ${code} District CAD verification.`,
        }),
      });
      if (res.ok) {
        const created = await res.json();
        userInspectedAlertIdRef.current = created.id;
        await fetchAlerts(true, selectedDistrict);
      }
    } catch (err) {
      console.error('Failed to simulate SOS:', err);
    }
  };

  const startVerificationCall = (alert) => {
    setSelectedAlert(alert);
    setCallStatus('DIALING');
    setCallTimer(0);
    setActiveCallModal(true);

    // Only transition PENDING -> CALLING; do not downgrade already dispatched/resolved cases
    const targetStatus = alert.status === 'PENDING' ? 'CALLING' : alert.status;
    updateAlertStatus(
      alert.id,
      targetStatus,
      'TELEPHONE_VERIFICATION_INITIATED',
      `Duty Officer [${officer.badge_id} - ${officer.officer_full_name}] dialed citizen mobile ${alert.phone_number}.`
    );

    setTimeout(() => setCallStatus('CONNECTED'), 1800);
  };

  return (
    <div className="police-portal-root">
      <header className="police-topbar">
        <div className="topbar-left">
          <ShieldAlert className="badge-icon" size={28} />
          <div className="topbar-text-group">
            <h1>{officer?.district_name ? `${officer.district_name.toUpperCase()} 112 CAD` : 'POLICE DISPATCH CENTER'}</h1>
            <span className="hq-tag">
              STATION: {officer?.station_name || 'Control Desk'} • OFFICER: <strong>{officer?.badge_id}</strong> ({officer?.officer_full_name || officerData.full_name})
            </span>
          </div>
        </div>

        <div className="topbar-right">
          {isStateAdmin ? (
            <div className="jurisdiction-switcher-group" title="Senior Officer Access: Multi-District Oversight">
              <Building size={14} className="switcher-icon" />
              <select
                className="district-select-dropdown"
                value={selectedDistrict}
                onChange={(e) => handleDistrictDropdownChange(e.target.value)}
              >
                <option value="ALL">⭐ ALL MAHARASHTRA DISTRICTS (State HQ)</option>
                <option value="PUN">📍 Pune & PCMC (PUN)</option>
                <option value="MUM">📍 Mumbai Metropolitan Zone (MUM)</option>
                <option value="THN">📍 Thane & Navi Mumbai (THN)</option>
                <option value="NSK">📍 Nashik City & Rural (NSK)</option>
                <option value="NGP">📍 Nagpur Commissionerate (NGP)</option>
                <option value="CSN">📍 Chh. Sambhajinagar / Aurangabad (CSN)</option>
                <option value="KOL">📍 Kolhapur District (KOL)</option>
                <option value="SOL">📍 Solapur District (SOL)</option>
                <option value="AMR">📍 Amravati District (AMR)</option>
                <option value="NAN">📍 Nanded Range (NAN)</option>
                <option value="SAT">📍 Satara District (SAT)</option>
              </select>
            </div>
          ) : (
            <div className="jurisdiction-locked-pill" title="Officer strictly geofenced on backend & frontend">
              <ShieldCheck size={14} className="locked-icon" />
              <span className="locked-badge-code">📍 {officer?.district_name || selectedDistrict} ({officer?.district_code || selectedDistrict})</span>
              <span className="locked-badge-text">LOCKED JURISDICTION</span>
            </div>
          )}

          <button
            className="btn-trigger-demo"
            onClick={() => handleSimulateSos(selectedDistrict)}
            title="Trigger an instant live test SOS call in currently selected district"
          >
            <Zap size={14} /> ⚡ Simulate SOS in {selectedDistrict === 'ALL' ? 'KOL' : selectedDistrict}
          </button>

          <button className="btn-recenter" onClick={recenterToDistrict} title="Reset camera to entire city bounds">
            <Crosshair size={14} /> City Overview
          </button>

          <div className="live-stat">
            <span className="stat-label">ACTIVE QUEUE</span>
            <span className="stat-val red">{alerts.filter(a => a.status === 'PENDING' || a.status === 'CALLING').length}</span>
          </div>

          <button className="btn-logout" onClick={onLogout} title="Sign Out of CAD Station">
            <LogOut size={15} /> Log Out
          </button>
        </div>
      </header>

      <div className="portal-body">
        <div className="alerts-queue-panel">
          <div className="queue-header">
            <h3>{selectedDistrict} DISPATCH QUEUE</h3>
            <span className="live-indicator">● LIVE</span>
          </div>

          <div className="alerts-list">
            {alerts.length === 0 ? (
              <div className="empty-queue-box">
                <ShieldCheck size={28} color="#10b981" />
                <p>No active distress signals in {selectedDistrict}.</p>
                <button className="btn-empty-simulate" onClick={() => handleSimulateSos(selectedDistrict)}>
                  <Zap size={13} /> Trigger Demo Beacon
                </button>
              </div>
            ) : (
              alerts.map(alert => (
                <div
                  key={alert.id}
                  className={`alert-card-item ${alert.status.toLowerCase()} ${selectedAlert?.id === alert.id ? 'selected' : ''}`}
                  onClick={() => handleSelectAlert(alert)}
                >
                  <div className="card-top-row">
                    <span className="citizen-title">{alert.user_name}</span>
                    <span className={`status-pill-badge ${alert.status.toLowerCase()}`}>
                      {alert.status.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="card-mid-row">
                    <span>📞 {alert.phone_number}</span>
                    <span className="district-tag-label">🏛️ {alert.district_code || 'UNASSIGNED'}</span>
                  </div>
                  <div className="card-bot-row">
                    <span>⚡ {alert.trigger_method}</span>
                    <span>📅 {formatDateTime(alert.created_at)}</span>
                  </div>
                  {alert.fir_sent_at && (
                    <div className="card-fir-sent-badge">
                      📄 FIR SENT TO CITIZEN • {alert.fir_number}
                    </div>
                  )}
                  {alert.officer_badge ? (
                    <div className="card-officer-assigned">
                      👮 Investigating: <strong>{alert.officer_name}</strong> ({alert.officer_badge})
                    </div>
                  ) : (
                    <div className="card-officer-unclaimed">⚠️ Case Pending Officer Claim</div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="queue-footer-status">
            <span>Showing {alerts.length} Incidents</span>
            <span className="scroll-hint">↕ Scroll for more</span>
          </div>
        </div>

        <div className="incident-dossier-panel">
          {incomingAlertBanner && (
            <div className="incoming-sos-banner" onClick={() => handleSelectAlert(incomingAlertBanner)}>
              <div className="incoming-beacon-pulse">🚨</div>
              <div className="incoming-text">
                <strong>LIVE EMERGENCY BEACON RECEIVED:</strong> {incomingAlertBanner.user_name} ({incomingAlertBanner.district_code || selectedDistrict}) • {incomingAlertBanner.trigger_method} • {formatDateTime(incomingAlertBanner.created_at)}
              </div>
              <button type="button" className="btn-view-incoming">VIEW DISTRESS SCENE ➔</button>
            </div>
          )}

          {selectedAlert ? (
            <div className={`dossier-card ${isMapExpanded ? 'compact-mode' : ''}`}>
              <div className="dossier-header">
                <div>
                  <div className="dossier-title-row">
                    <h2>INCIDENT DOSSIER #{selectedAlert.id} - {selectedAlert.user_name}</h2>
                    <span className={`status-pill-badge ${selectedAlert.status.toLowerCase()}`}>
                      {selectedAlert.status.replace('_', ' ')}
                    </span>
                  </div>
                  <span className="dossier-subtitle">
                    Jurisdiction: <strong>{selectedAlert.district_name || selectedAlert.district_code}</strong> | Citizen Phone: <strong>{selectedAlert.phone_number}</strong> | Reported: <strong>{formatDateTime(selectedAlert.created_at)}</strong> | Trigger: {selectedAlert.trigger_method}
                  </span>
                </div>
                <div className="header-actions-group">
                  <button className="btn-call-citizen" onClick={() => startVerificationCall(selectedAlert)}>
                    <PhoneCall size={16} /> CALL CITIZEN
                  </button>
                  <button className="btn-export-dossier" onClick={handleOpenFirModal} title="Register, Send to Citizen App, or Print Official Legal FIR">
                    <FileText size={15} /> {selectedAlert.fir_sent_at ? 'FIR (SENT)' : 'REGISTER / FIR'}
                  </button>
                  <button
                    className="btn-toggle-view"
                    onClick={() => setIsMapExpanded(!isMapExpanded)}
                    title={isMapExpanded ? 'Restore Full Dossier' : 'Maximize Map Area'}
                  >
                    {isMapExpanded ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                    {isMapExpanded ? 'Show Dossier' : 'Maximize Map'}
                  </button>
                </div>
              </div>

              {!isMapExpanded && (
                <>
                  <div className="ai-risk-strip">
                    <div className="ai-risk-left">
                      <BrainCircuit size={17} className="ai-circuit-icon" />
                      <span className="ai-risk-title">AI SPATIO-TEMPORAL RISK:</span>
                      {aiRiskPrediction ? (
                        <span className={`ai-score-pill ${aiRiskPrediction.safety_level.toLowerCase()}`}>
                          {aiRiskPrediction.safety_level} RISK • Safety: {aiRiskPrediction.safety_score_pct}%
                        </span>
                      ) : (
                        <span className="ai-score-pill loading">Evaluating Local Zone & Time Context...</span>
                      )}
                      {aiRiskParams && (
                        <span className="ai-context-meta">
                          {aiRiskParams.nearest_zone ? `Zone: ${aiRiskParams.nearest_zone} • ` : ''}
                          Nearby Incidents: {aiRiskParams.incident_count} • Light {aiRiskParams.lighting_score}/10
                        </span>
                      )}
                    </div>
                    <div className="ai-risk-right">
                      <span className="ai-model-tag">{aiRiskPrediction?.model_used || 'RandomForest (50 Trees)'}</span>
                    </div>
                  </div>

                  {selectedAlert.audio_note && (
                    <div className="audio-evidence-player">
                      <div className="audio-label-group">
                        <Volume2 size={15} color="#00d2ff" />
                        <span>Citizen Distress Voice Transmission:</span>
                      </div>
                      <audio controls src={selectedAlert.audio_note} className="audio-inline-player">
                        Your browser does not support the audio element.
                      </audio>
                    </div>
                  )}

                  <div className="protocol-bar">
                    <span className="protocol-label">DISPATCH PROTOCOL:</span>
                    <input
                      type="text"
                      className="officer-notes-input"
                      placeholder="Optional call verification remarks / patrol unit note..."
                      value={officerNotes}
                      onChange={(e) => setOfficerNotes(e.target.value)}
                    />
                    <button
                      className="btn-protocol dispatch"
                      onClick={() => updateAlertStatus(
                        selectedAlert.id,
                        'CONFIRMED_DISPATCH',
                        'PATROL_DISPATCHED',
                        `Distress confirmed by Duty Officer [${officer.badge_id}]. Quick Response Patrol dispatched.`
                      )}
                    >
                      <Car size={15} /> DISPATCH PATROL
                    </button>
                    <button
                      className="btn-protocol false-alarm"
                      onClick={() => updateAlertStatus(
                        selectedAlert.id,
                        'FALSE_ALARM',
                        'MARKED_FALSE_ALARM',
                        `Verified by Officer [${officer.badge_id}]: Accidental trigger confirmed.`
                      )}
                    >
                      <AlertTriangle size={15} /> FALSE ALARM
                    </button>
                    <button
                      className="btn-protocol resolve"
                      onClick={() => updateAlertStatus(
                        selectedAlert.id,
                        'RESOLVED',
                        'CASE_RESOLVED',
                        `Patrol secured scene. Citizen confirmed safe by Officer [${officer.badge_id}]. Case closed.`
                      )}
                    >
                      <CheckCircle size={15} /> RESOLVE & CLOSE
                    </button>
                  </div>

                  <div className="accountability-box">
                    <div className="accountability-header">
                      <History size={14} /> <strong>LEGAL AUDIT TRAIL & OFFICER RESPONSIBILITY LOG:</strong>
                      <span className="officer-in-charge">
                        Accountable: <strong>{selectedAlert.officer_name || 'Unclaimed'}</strong> ({selectedAlert.officer_badge || officer.badge_id})
                      </span>
                    </div>
                    <div className="audit-timeline">
                      {selectedAlert.audit_logs && selectedAlert.audit_logs.length > 0 ? (
                        selectedAlert.audit_logs.map(log => (
                          <div key={log.id} className="audit-entry">
                            <span className="audit-time">{formatDateTime(log.timestamp)}</span>
                            <span className="audit-officer">[{log.officer_badge} - {log.officer_name}]:</span>
                            <span className="audit-action">{log.action_type}</span>
                            <span className="audit-notes">- {log.remarks}</span>
                          </div>
                        ))
                      ) : (
                        <div className="audit-entry empty">No official actions recorded yet. Ingested from mobile beacon.</div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="standby-dossier-card">
              <div className="standby-content">
                <ShieldCheck size={36} color="#10b981" />
                <h3>{selectedDistrict === 'ALL' ? 'MAHARASHTRA STATE 112 CAD MONITOR' : `${selectedDistrict} DISTRICT DISPATCH DESK ACTIVE`}</h3>
                <p>All emergency channels and GPS beacons active. Standing by for incoming distress signals.</p>
                <button type="button" className="btn-simulate-sos" onClick={() => handleSimulateSos(selectedDistrict)}>
                  <Zap size={15} /> ⚡ Simulate Live Citizen Distress Beacon in {selectedDistrict}
                </button>
              </div>
            </div>
          )}

          <div className={`gis-map-container ${isMapExpanded ? 'expanded' : ''}`}>
            <MapContainer
              center={initialCenter}
              zoom={isStateAdmin ? 8 : 12}
              style={{ height: '100%', width: '100%' }}
              scrollWheelZoom={true}
            >
              <MapController navEvent={navEvent} isMapExpanded={isMapExpanded} />
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution="&copy; OpenStreetMap contributors"
              />

              {alerts.map(a => (
                <Marker
                  key={a.id}
                  position={[a.latitude, a.longitude]}
                  icon={createStatusMarkerIcon(a.status, selectedAlert?.id === a.id)}
                  eventHandlers={{ click: () => handleSelectAlert(a) }}
                >
                  <Popup>
                    <div style={{ color: '#09111e', fontSize: '12px' }}>
                      <strong>🚨 {a.user_name}</strong><br />
                      <strong>District:</strong> {a.district_name || a.district_code}<br />
                      <strong>Phone:</strong> {a.phone_number}<br />
                      <strong>Reported:</strong> {formatDateTime(a.created_at)}<br />
                      <strong>Status:</strong> {a.status}<br />
                      <strong>Trigger:</strong> {a.trigger_method}<br />
                      <strong>Officer:</strong> {a.officer_name ? `${a.officer_name} (${a.officer_badge})` : 'Pending Assignment'}
                      {a.fir_sent_at && (<><br /><strong>FIR:</strong> {a.fir_number} (Sent)</>)}
                    </div>
                  </Popup>
                </Marker>
              ))}

              {safetyZones.map(z => (
                <Circle
                  key={z.id}
                  center={[z.latitude, z.longitude]}
                  radius={z.radius_meters || 500}
                  pathOptions={{
                    color: z.safety_level === 'SAFE' ? '#2ecc71' : z.safety_level === 'MODERATE' ? '#f39c12' : '#e74c3c',
                    fillColor: z.safety_level === 'SAFE' ? '#2ecc71' : z.safety_level === 'MODERATE' ? '#f39c12' : '#e74c3c',
                    fillOpacity: 0.22,
                    weight: 2,
                  }}
                >
                  <Popup>
                    <div style={{ color: '#09111e', fontSize: '12px' }}>
                      <strong>{z.area_name}</strong> ({z.safety_level})<br />
                      {z.description}<br />
                      <strong>Incident Density:</strong> {z.incident_count} reports
                    </div>
                  </Popup>
                </Circle>
              ))}
            </MapContainer>
          </div>
        </div>
      </div>

      {activeCallModal && selectedAlert && (
        <div className="call-modal-overlay">
          <div className="call-modal-box">
            <div className="call-avatar">
              <PhoneCall size={38} className={callStatus === 'DIALING' ? 'ringing-phone' : ''} />
            </div>
            <h3>Citizen Verification Call Console</h3>
            <span className="call-target-name">{selectedAlert.user_name}</span>
            <span className="call-target-phone">{selectedAlert.phone_number}</span>

            <div className="call-timer-box">
              {callStatus === 'DIALING' ? (
                <span className="dialing-text">Dialing citizen telephone line...</span>
              ) : (
                <span className="connected-text">
                  Call Connected • {String(Math.floor(callTimer / 60)).padStart(2, '0')}:{String(callTimer % 60).padStart(2, '0')}
                </span>
              )}
            </div>

            <div className="call-dialogue-prompt">
              <strong>Mandatory Legal Verification Script ({officer.badge_id}):</strong>
              <p>
                &ldquo;This is {officer.station_name} Officer {officer.officer_full_name} (Badge {officer.badge_id}).
                We have received an automated emergency distress beacon from your coordinates ({selectedAlert.latitude.toFixed(4)}, {selectedAlert.longitude.toFixed(4)}).
                Please confirm your safety status.&rdquo;
              </p>
            </div>

            <input
              type="text"
              className="officer-notes-input modal-notes"
              placeholder="Record verification summary during call..."
              value={officerNotes}
              onChange={(e) => setOfficerNotes(e.target.value)}
            />

            <div className="modal-call-actions">
              <button
                className="btn-call-end confirm"
                onClick={() => {
                  setActiveCallModal(false);
                  updateAlertStatus(
                    selectedAlert.id,
                    'CONFIRMED_DISPATCH',
                    'CITIZEN_DISTRESS_CONFIRMED',
                    `Officer [${officer.badge_id}] verified distress over phone. Patrol team dispatched immediately.`
                  );
                }}
              >
                Citizen In Danger - Dispatch Patrol
              </button>
              <button
                className="btn-call-end false"
                onClick={() => {
                  setActiveCallModal(false);
                  updateAlertStatus(
                    selectedAlert.id,
                    'FALSE_ALARM',
                    'ACCIDENTAL_TRIGGER_VERIFIED',
                    `Officer [${officer.badge_id}] verified accidental movement with citizen.`
                  );
                }}
              >
                Citizen Confirmed Accidental Trigger
              </button>
            </div>
          </div>
        </div>
      )}

      {showFirModal && selectedAlert && (
        <div className="call-modal-overlay print-overlay-root">
          <div className="fir-modal-box">
            <div className="fir-modal-header">
              <div className="fir-header-left">
                <FileText size={24} color="#00d2ff" />
                <div>
                  <h3>MAHARASHTRA STATE POLICE • 112 CAD INCIDENT REPORT</h3>
                  <span>GOVERNMENT OF MAHARASHTRA • EMERGENCY DISPATCH & LEGAL DOSSIER</span>
                </div>
              </div>
              <button className="btn-close-modal" onClick={() => setShowFirModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="fir-printable-body">
              <div className="fir-meta-grid">
                <div><strong>Incident Dossier ID:</strong> #{selectedAlert.id}</div>
                <div><strong>SOS Date &amp; Time:</strong> {formatDateTime(selectedAlert.created_at)}</div>
                <div><strong>FIR Number:</strong> {selectedAlert.fir_number || `Draft (will assign MH-${selectedAlert.district_code || 'MH'}-${new Date(selectedAlert.created_at).getFullYear()}-${String(selectedAlert.id).padStart(4, '0')})`}</div>
                <div><strong>Citizen App Delivery:</strong> {selectedAlert.fir_sent_at ? <span className="fir-status resolved">SENT ({formatDateTime(selectedAlert.fir_sent_at)})</span> : <span className="fir-status pending">NOT SENT YET</span>}</div>
                <div><strong>Jurisdiction:</strong> {selectedAlert.district_name || selectedAlert.district_code}</div>
                <div><strong>Current Status:</strong> <span className={`fir-status ${selectedAlert.status.toLowerCase()}`}>{selectedAlert.status}</span></div>
                <div><strong>Citizen Name:</strong> {selectedAlert.user_name}</div>
                <div><strong>Citizen Mobile:</strong> {selectedAlert.phone_number}</div>
                <div><strong>GPS Coordinates:</strong> {selectedAlert.latitude.toFixed(5)}, {selectedAlert.longitude.toFixed(5)}</div>
                <div><strong>Trigger Mechanism:</strong> {selectedAlert.trigger_method}</div>
              </div>

              <div className="fir-section-title">OFFICER FIR SUMMARY / CITIZEN INSTRUCTIONS</div>
              <div className="fir-remarks-wrap">
                <textarea
                  className="fir-remarks-input no-print"
                  rows={2}
                  placeholder="Optional FIR summary, applicable BNS/IPC sections, or next steps shown on the citizen's mobile app..."
                  value={firRemarks}
                  onChange={(e) => setFirRemarks(e.target.value)}
                />
                {(selectedAlert.fir_remarks || firRemarks) && (
                  <p className="fir-remarks-print-text">{firRemarks || selectedAlert.fir_remarks}</p>
                )}
              </div>

              {firFeedback && (
                <div className={`fir-feedback-banner ${firFeedback.type} no-print`}>
                  {firFeedback.type === 'success' ? '✅ ' : '⚠️ '}
                  {firFeedback.text}
                </div>
              )}

              <div className="fir-section-title">AI SPATIO-TEMPORAL CRIME RISK ASSESSMENT</div>
              <div className="fir-ai-box">
                {aiRiskPrediction ? (
                  <p>
                    <strong>Random Forest Evaluation:</strong> Risk Level: <strong>{aiRiskPrediction.safety_level}</strong> |{' '}
                    Safety Score: <strong>{aiRiskPrediction.safety_score_pct}%</strong> |{' '}
                    Nearby Incidents: <strong>{aiRiskParams?.incident_count ?? 'N/A'}</strong> |{' '}
                    Model: <strong>{aiRiskPrediction.model_used}</strong>
                  </p>
                ) : (
                  <p>AI Risk Evaluation Active.</p>
                )}
              </div>

              <div className="fir-section-title">LEGAL CHAIN OF CUSTODY &amp; AUDIT TRAIL LOG</div>
              <div className="fir-audit-table">
                {selectedAlert.audit_logs && selectedAlert.audit_logs.length > 0 ? (
                  selectedAlert.audit_logs.map(log => (
                    <div key={log.id} className="fir-audit-row">
                      <span className="log-time">{formatDateTime(log.timestamp)}</span>
                      <span className="log-officer">[{log.officer_badge}] {log.officer_name}:</span>
                      <span className="log-action">[{log.action_type}]</span>
                      <span className="log-remarks">{log.remarks}</span>
                    </div>
                  ))
                ) : (
                  <div>Beacon Ingested from Citizen Mobile App.</div>
                )}
              </div>

              <div className="fir-footer-sign">
                <div>
                  <strong>Duty Officer in Charge:</strong><br />
                  {selectedAlert.fir_officer_name || officer.officer_full_name || officerData.full_name} [{selectedAlert.fir_officer_badge || officer.badge_id}]<br />
                  <span>{selectedAlert.fir_station || officer.station_name}</span>
                </div>
                <div className="digital-signature-seal">
                  <span>🔒 DIGITALLY VERIFIED CAD RECORD</span>
                  <span>SAFEZONE 24/7 AUTONOMOUS GATEWAY</span>
                </div>
              </div>
            </div>

            <div className="fir-modal-actions">
              <button className="btn-send-fir" onClick={handleSendFirToCitizen} disabled={sendingFir}>
                <Send size={15} /> {sendingFir ? 'Sending FIR...' : (selectedAlert.fir_sent_at ? 'Resend FIR to Citizen App' : 'Send FIR to Citizen App')}
              </button>
              <button className="btn-print" onClick={() => window.print()}>
                <Printer size={16} /> Print Official Legal FIR
              </button>
              <button className="btn-done" onClick={() => setShowFirModal(false)}>
                Close Dossier
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
