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
  FileText,
  Volume2,
  Printer,
  Send,
  Lock,
  Radio,
  Clock,
  Save,
  Check,
  X
} from 'lucide-react';
import { MapContainer, TileLayer, Marker, Popup, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { API_BASE, WS_BASE, authHeaders } from '../config';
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
  const [wsConnected, setWsConnected] = useState(false);
  const [telephonyInfo, setTelephonyInfo] = useState({ voip_configured: false, provider: null, mode: 'tel_fallback' });
  const [officerCallbackPhone, setOfficerCallbackPhone] = useState(officer?.phone_number || '');
  const [voipFeedback, setVoipFeedback] = useState(null);
  const [bridgingCall, setBridgingCall] = useState(false);
  const [showFirModal, setShowFirModal] = useState(false);
  const [firRemarks, setFirRemarks] = useState('');
  const [sendingFir, setSendingFir] = useState(false);
  const [firFeedback, setFirFeedback] = useState(null);
  const [showDispatchModal, setShowDispatchModal] = useState(false);
  const [dispatchEta, setDispatchEta] = useState(10);
  const [groundOfficerName, setGroundOfficerName] = useState('');
  const [groundOfficerPhone, setGroundOfficerPhone] = useState('');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [actionError, setActionError] = useState(null);
  const [claimingCase, setClaimingCase] = useState(false);
  const [togglingStrobe, setTogglingStrobe] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [noteSavedFlash, setNoteSavedFlash] = useState(false);
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [navEvent, setNavEvent] = useState(null);
  const strobeAudioCtxRef = useRef(null);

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

    // Fallback HTTP sync (3s when WebSocket is offline, 15s safety net when WS is live)
    const interval = setInterval(() => {
      fetchAlerts(false, selectedDistrict, seq);
    }, wsConnected ? 15000 : 3000);
    return () => clearInterval(interval);
  }, [selectedDistrict, wsConnected]);

  // Real-time WebSocket stream for instant CAD updates (with auto-reconnect + polling fallback)
  useEffect(() => {
    if (!token) return undefined;
    let ws = null;
    let reconnectTimer = null;
    let closedByUnmount = false;

    const connect = () => {
      try {
        ws = new WebSocket(`${WS_BASE}/ws/cad/?token=${encodeURIComponent(token)}`);
        ws.onopen = () => {
          setWsConnected(true);
        };
        ws.onmessage = () => {
          fetchAlerts(false, selectedDistrict, activeDistrictSeqRef.current);
        };
        ws.onerror = () => {
          setWsConnected(false);
        };
        ws.onclose = () => {
          setWsConnected(false);
          if (!closedByUnmount) {
            reconnectTimer = setTimeout(connect, 4000);
          }
        };
      } catch (e) {
        setWsConnected(false);
      }
    };
    connect();

    return () => {
      closedByUnmount = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        try { ws.close(); } catch (e) {}
      }
    };
  }, [token, selectedDistrict]);

  // Check cloud VoIP bridge status once on mount
  useEffect(() => {
    fetch(`${API_BASE}/telephony/status/`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => { if (data) setTelephonyInfo(data); })
      .catch(() => {});
  }, []);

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

  // Subtle repeating CAD siren pulse while selected case has an active strobe alert
  useEffect(() => {
    if (!selectedAlert?.strobe_active) return undefined;
    const playTone = () => {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (!AudioCtx) return;
        if (!strobeAudioCtxRef.current) strobeAudioCtxRef.current = new AudioCtx();
        const ctx = strobeAudioCtxRef.current;
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(880, ctx.currentTime);
        osc.frequency.linearRampToValueAtTime(640, ctx.currentTime + 0.25);
        gain.gain.setValueAtTime(0.06, ctx.currentTime);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.3);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.32);
      } catch (e) {}
    };
    const iv = setInterval(playTone, 1400);
    return () => clearInterval(iv);
  }, [selectedAlert?.id, selectedAlert?.strobe_active]);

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

  const updateAlertStatus = async (alertId, newStatus, actionType, defaultNotes = '', extraPayload = {}) => {
    const customNote = (extraPayload.customNotes !== undefined ? extraPayload.customNotes : officerNotes).trim();
    const finalNotes = customNote && defaultNotes
      ? `${customNote} (${defaultNotes})`
      : (customNote || defaultNotes);
    setActionError(null);
    const body = {
      status: newStatus,
      notes: finalNotes,
      action_type: actionType,
    };
    if (extraPayload.dispatch_eta_minutes !== undefined) body.dispatch_eta_minutes = extraPayload.dispatch_eta_minutes;
    if (extraPayload.ground_officer_name !== undefined) body.ground_officer_name = extraPayload.ground_officer_name;
    if (extraPayload.ground_officer_phone !== undefined) body.ground_officer_phone = extraPayload.ground_officer_phone;

    try {
      const res = await fetch(`${API_BASE}/sos/${alertId}/update_status/`, {
        method: 'PATCH',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify(body),
      });
      if (res.status === 401) {
        onLogout();
        return false;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || 'Action denied by server.');
        await fetchAlerts(false, selectedDistrict);
        return false;
      }
      if (data.alert) setSelectedAlert(data.alert);
      setOfficerNotes('');
      setTimeout(() => fetchAlerts(false, selectedDistrict), 200);
      return true;
    } catch (e) {
      console.error(e);
      setActionError('Network error while updating case.');
      return false;
    }
  };

  const handleClaimCase = async (alert, forceOverride = false) => {
    if (!alert || claimingCase) return;
    setClaimingCase(true);
    setActionError(null);
    try {
      const res = await fetch(`${API_BASE}/sos/${alert.id}/claim_case/`, {
        method: 'POST',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ force_override: forceOverride }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || 'Unable to claim case.');
        await fetchAlerts(false, selectedDistrict);
        return;
      }
      if (data.alert) setSelectedAlert(data.alert);
      await fetchAlerts(false, selectedDistrict);
    } catch (e) {
      setActionError('Network error while claiming case.');
    } finally {
      setClaimingCase(false);
    }
  };

  const handleSaveOfficerNote = async () => {
    const text = officerNotes.trim();
    if (!selectedAlert || !text || savingNote || isLockedByOther) return;
    setSavingNote(true);
    try {
      const ok = await updateAlertStatus(
        selectedAlert.id,
        '',
        'OFFICER_REMARK_LOGGED',
        '',
        { customNotes: text }
      );
      if (ok) {
        setNoteSavedFlash(true);
        setTimeout(() => setNoteSavedFlash(false), 2000);
      }
    } finally {
      setSavingNote(false);
    }
  };

  const handleOpenDispatchModal = () => {
    if (!selectedAlert) return;
    setActionError(null);
    setDispatchEta(selectedAlert.dispatch_eta_minutes || 10);
    setGroundOfficerName(selectedAlert.ground_officer_name || officer.officer_full_name || officerData.full_name || '');
    setGroundOfficerPhone(selectedAlert.ground_officer_phone || officer.phone_number || '');
    setDispatchNotes(officerNotes.trim());
    setShowDispatchModal(true);
  };

  const handleConfirmDispatch = async () => {
    if (!selectedAlert) return;
    const gName = groundOfficerName.trim();
    const gPhone = groundOfficerPhone.trim();
    const etaNum = parseInt(dispatchEta, 10);
    if (!gName || !gPhone) {
      setActionError('Please enter both the Ground Officer Name and Contact Number.');
      return;
    }
    if (Number.isNaN(etaNum) || etaNum < 1 || etaNum > 180) {
      setActionError('Please enter a valid ETA between 1 and 180 minutes.');
      return;
    }
    const ok = await updateAlertStatus(
      selectedAlert.id,
      'CONFIRMED_DISPATCH',
      'PATROL_DISPATCHED',
      `Distress confirmed by Duty Officer [${officer.badge_id}]. Quick Response Unit dispatched.`,
      {
        customNotes: dispatchNotes,
        dispatch_eta_minutes: etaNum,
        ground_officer_name: gName,
        ground_officer_phone: gPhone,
      }
    );
    if (ok) {
      setShowDispatchModal(false);
      setDispatchNotes('');
    }
  };

  const handleToggleStrobe = async (targetActive) => {
    if (!selectedAlert || togglingStrobe) return;
    setTogglingStrobe(true);
    setActionError(null);
    try {
      const res = await fetch(`${API_BASE}/sos/${selectedAlert.id}/toggle_strobe/`, {
        method: 'POST',
        headers: authHeaders(token, { 'Content-Type': 'application/json' }),
        body: JSON.stringify({ active: targetActive }),
      });
      if (res.status === 401) {
        onLogout();
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setActionError(data.error || 'Only the handling officer can control this strobe alert.');
        await fetchAlerts(false, selectedDistrict);
        return;
      }
      if (data.alert) setSelectedAlert(data.alert);
      await fetchAlerts(false, selectedDistrict);
    } catch (e) {
      setActionError('Network error while toggling strobe alert.');
    } finally {
      setTogglingStrobe(false);
    }
  };

  const handleSelectAlert = (alert) => {
    userInspectedAlertIdRef.current = alert.id;
    setSelectedAlert(alert);
    setOfficerNotes('');
    setActionError(null);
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

  useEffect(() => {
    if (!showAuditModal) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setShowAuditModal(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAuditModal]);

  const handleDistrictDropdownChange = (dist) => {
    setSelectedDistrict(dist);
    setSelectedAlert(null);
    setShowAuditModal(false);
    setAiRiskPrediction(null);
    setAiRiskParams(null);
    userInspectedAlertIdRef.current = null;
  };

  const recenterToDistrict = () => {
    const target = MAHARASHTRA_COORDS[selectedDistrict] || MAHARASHTRA_COORDS.ALL;
    setNavEvent({ lat: target.lat, lng: target.lng, zoom: target.zoom || 12, id: Date.now() });
  };

  const isSelectedClaimed = Boolean(selectedAlert?.assigned_officer || selectedAlert?.officer_badge);
  const isSelectedOwnedByMe = Boolean(
    selectedAlert && (
      (selectedAlert.assigned_officer && selectedAlert.assigned_officer === officer.id) ||
      (selectedAlert.officer_badge && selectedAlert.officer_badge === officer.badge_id)
    )
  );
  const isLockedByOther = Boolean(isSelectedClaimed && !isSelectedOwnedByMe && !isStateAdmin);
  const isSeniorOverrideView = Boolean(isSelectedClaimed && !isSelectedOwnedByMe && isStateAdmin);

  const startVerificationCall = (alert) => {
    const claimedByOther = Boolean(
      alert.officer_badge && alert.officer_badge !== officer.badge_id && !isStateAdmin
    );
    if (claimedByOther) {
      setActionError(`Case Locked: Assigned to ${alert.officer_name} (${alert.officer_badge}). Only the handling officer or a senior State HQ rank can call or act on this case.`);
      return;
    }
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
            <span className={`live-indicator ${wsConnected ? 'ws-live' : ''}`} title={wsConnected ? 'Real-time WebSocket stream connected' : 'Live HTTP polling fallback active'}>
              {wsConnected ? '● LIVE WS' : '● LIVE SYNC'}
            </span>
          </div>

          <div className="alerts-list">
            {alerts.length === 0 ? (
              <div className="empty-queue-box">
                <ShieldCheck size={28} color="#10b981" />
                <p>No active distress signals in {selectedDistrict}. Standing by for live citizen beacons.</p>
              </div>
            ) : (
              alerts.map(alert => {
                const ownedByMe = Boolean(alert.officer_badge && alert.officer_badge === officer.badge_id);
                return (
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
                  {alert.strobe_active && (
                    <div className="card-strobe-live-badge">
                      🚨 STROBE, SIREN &amp; FLASH ACTIVE
                    </div>
                  )}
                  {alert.dispatch_eta_minutes && (
                    <div className="card-eta-badge">
                      🚓 ETA: {alert.dispatch_eta_minutes} min • {alert.ground_officer_name}
                    </div>
                  )}
                  {alert.fir_sent_at && (
                    <div className="card-fir-sent-badge">
                      📄 FIR SENT TO CITIZEN • {alert.fir_number}
                    </div>
                  )}
                  {alert.officer_badge ? (
                    <div className={`card-officer-assigned ${ownedByMe ? 'owned-by-me' : 'locked-other'}`}>
                      {ownedByMe ? '🔒 Locked by YOU' : '🔒 Locked'}: <strong>{alert.officer_name}</strong> ({alert.officer_badge})
                    </div>
                  ) : (
                    <div className="card-officer-unclaimed">⚠️ Unclaimed • Open to Claim</div>
                  )}
                </div>
                );
              })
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
                    Jurisdiction: <strong>{selectedAlert.district_name || selectedAlert.district_code}</strong> | Citizen Phone: <strong>{selectedAlert.phone_number}</strong> | Reported: <strong>{formatDateTime(selectedAlert.created_at)}</strong> | Trigger: {selectedAlert.trigger_method} | Accountable: <strong>{selectedAlert.officer_name || 'Unclaimed'}</strong>{selectedAlert.officer_badge ? ` (${selectedAlert.officer_badge})` : ''}
                  </span>
                </div>
                <div className="header-actions-group">
                  {!isSelectedClaimed && (
                    <button
                      className="btn-claim-case"
                      disabled={claimingCase}
                      onClick={() => handleClaimCase(selectedAlert, false)}
                      title="Claim and lock this case exclusively to your badge"
                    >
                      <Lock size={15} /> {claimingCase ? 'CLAIMING...' : 'CLAIM CASE'}
                    </button>
                  )}
                  <button
                    className={`btn-strobe-control ${selectedAlert.strobe_active ? 'active' : ''}`}
                    disabled={isLockedByOther || togglingStrobe}
                    onClick={() => handleToggleStrobe(!selectedAlert.strobe_active)}
                    title={isLockedByOther ? 'Only handling officer or senior rank can control strobe' : 'Activate or deactivate synchronized siren, flashing light & vibration on citizen phone'}
                  >
                    <Radio size={15} /> {selectedAlert.strobe_active ? 'TURN OFF STROBE' : 'STROBE ALERT'}
                  </button>
                  <button
                    className="btn-call-citizen"
                    disabled={isLockedByOther}
                    onClick={() => startVerificationCall(selectedAlert)}
                  >
                    <PhoneCall size={16} /> CALL CITIZEN
                  </button>
                  <button
                    className="btn-export-dossier"
                    disabled={isLockedByOther}
                    onClick={handleOpenFirModal}
                    title="Register, Send to Citizen App, or Print Official Legal FIR"
                  >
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

              {selectedAlert.strobe_active && (
                <div className="strobe-active-officer-bar">
                  <div className="strobe-bar-text">
                    <strong>🚨 LIVE STROBE ALERT ACTIVE</strong> — Flashing screen, camera torch, alarm siren &amp; vibration active on citizen phone (triggered by {selectedAlert.strobe_triggered_by || 'Emergency Strobe'}). <strong>Only the handling officer can turn this off.</strong>
                  </div>
                  {!isLockedByOther && (
                    <button
                      className="btn-strobe-stop-inline"
                      disabled={togglingStrobe}
                      onClick={() => handleToggleStrobe(false)}
                    >
                      {togglingStrobe ? 'Stopping...' : 'TURN OFF STROBE'}
                    </button>
                  )}
                </div>
              )}

              {isLockedByOther && (
                <div className="case-locked-warning-bar">
                  <Lock size={15} />
                  <span>
                    <strong>READ-ONLY • CASE LOCKED:</strong> Assigned to <strong>{selectedAlert.officer_name}</strong> ({selectedAlert.officer_badge}). Only the handling officer or a senior rank (State HQ / DGP) can modify, dispatch, toggle strobe, send FIR, or resolve this case.
                  </span>
                </div>
              )}

              {isSeniorOverrideView && (
                <div className="senior-override-bar">
                  <span>
                    ⭐ <strong>Senior Rank Oversight:</strong> Case handled by <strong>{selectedAlert.officer_name}</strong> ({selectedAlert.officer_badge}). Any action you take is logged as <code>[SENIOR OVERRIDE]</code>.
                  </span>
                  <button
                    className="btn-takeover-case"
                    disabled={claimingCase}
                    onClick={() => handleClaimCase(selectedAlert, true)}
                  >
                    Take Over Case
                  </button>
                </div>
              )}

              {actionError && (
                <div className="fir-feedback-banner error" style={{ marginBottom: '6px' }}>
                  ⚠️ {actionError}
                </div>
              )}

              {selectedAlert.dispatch_eta_minutes && (
                <div className="dispatch-unit-strip">
                  <Clock size={15} />
                  <span style={{ flex: 1 }}>
                    <strong>GROUND UNIT DISPATCHED:</strong> Officer <strong>{selectedAlert.ground_officer_name}</strong> ({selectedAlert.ground_officer_phone}) • <strong>ETA: {selectedAlert.dispatch_eta_minutes} min</strong>
                    {selectedAlert.dispatched_at ? ` • Dispatched ${formatDateTime(selectedAlert.dispatched_at)}` : ''}
                  </span>
                  {selectedAlert.ground_officer_phone && (
                    <a
                      className="btn-strip-dial"
                      href={`tel:${String(selectedAlert.ground_officer_phone).replace(/[^+\d]/g, '')}`}
                      title="Dial ground response officer directly via system dialer / Phone Link"
                    >
                      <PhoneCall size={13} /> Call Unit
                    </a>
                  )}
                </div>
              )}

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
                      <span
                        className="ai-model-tag"
                        title={aiRiskPrediction?.cv_accuracy_pct ? `5-Fold CV Accuracy: ${aiRiskPrediction.cv_accuracy_pct}% • Source: ${aiRiskPrediction.dataset_source || 'baseline'}` : undefined}
                      >
                        {aiRiskPrediction?.model_used || 'RandomForest (100 Trees)'}
                        {aiRiskPrediction?.cv_accuracy_pct ? ` • CV ${aiRiskPrediction.cv_accuracy_pct}%` : ''}
                      </span>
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
                      placeholder={isLockedByOther ? 'Case locked by assigned officer' : 'Optional call verification remarks / patrol unit note... (Enter to save)'}
                      disabled={isLockedByOther || savingNote}
                      value={officerNotes}
                      onChange={(e) => setOfficerNotes(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && officerNotes.trim()) {
                          e.preventDefault();
                          handleSaveOfficerNote();
                        }
                      }}
                    />
                    <button
                      type="button"
                      className={`btn-protocol save-note ${noteSavedFlash ? 'saved' : ''}`}
                      disabled={isLockedByOther || savingNote || (!officerNotes.trim() && !noteSavedFlash)}
                      onClick={handleSaveOfficerNote}
                      title="Save remark directly to this case's Legal Audit Trail without changing status"
                    >
                      {noteSavedFlash ? <Check size={14} /> : <Save size={14} />}
                      {noteSavedFlash ? 'SAVED' : (savingNote ? 'SAVING...' : 'SAVE')}
                    </button>
                    <button
                      type="button"
                      className={`btn-audit-log-icon ${showAuditModal ? 'active' : ''}`}
                      onClick={() => setShowAuditModal(true)}
                      title={`Legal Audit Trail & Officer Responsibility Log (${selectedAlert.audit_logs?.length || 0} events) • Accountable: ${selectedAlert.officer_name || 'Unclaimed'}${selectedAlert.officer_badge ? ` (${selectedAlert.officer_badge})` : ''}`}
                      aria-label="Open Legal Audit Trail & Officer Responsibility Log"
                    >
                      <History size={16} />
                      {(selectedAlert.audit_logs?.length || 0) > 0 && (
                        <span className="audit-count-badge">{selectedAlert.audit_logs.length}</span>
                      )}
                    </button>
                    <button
                      className="btn-protocol dispatch"
                      disabled={isLockedByOther}
                      onClick={handleOpenDispatchModal}
                    >
                      <Car size={15} /> DISPATCH PATROL
                    </button>
                    <button
                      className="btn-protocol false-alarm"
                      disabled={isLockedByOther}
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
                      disabled={isLockedByOther}
                      onClick={() => updateAlertStatus(
                        selectedAlert.id,
                        'RESOLVED',
                        'CASE_RESOLVED',
                        `Patrol secured scene. Citizen confirmed safe by Officer [${officer.badge_id}]. Case closed.`
                      )}
                    >
                      <CheckCircle size={15} /> RESOLVE &amp; CLOSE
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : (
            <div className="standby-dossier-card">
              <div className="standby-content">
                <ShieldCheck size={36} color="#10b981" />
                <h3>{selectedDistrict === 'ALL' ? 'MAHARASHTRA STATE 112 CAD MONITOR' : `${selectedDistrict} DISTRICT DISPATCH DESK ACTIVE`}</h3>
                <p>All emergency channels and GPS beacons active. Standing by for live citizen distress signals.</p>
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

              {alerts
                .filter(a => a.status !== 'RESOLVED' && a.status !== 'FALSE_ALARM')
                .map(a => (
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
            <button
              className="btn-close-modal call-modal-close"
              onClick={() => { setActiveCallModal(false); setVoipFeedback(null); }}
              aria-label="Close Call Console"
            >
              <X size={18} />
            </button>
            <div className="call-avatar">
              <PhoneCall size={38} className={callStatus === 'DIALING' ? 'ringing-phone' : ''} />
            </div>
            <h3>Citizen Verification Call Console</h3>
            <span className="call-target-name">{selectedAlert.user_name}</span>
            <span className="call-target-phone">{selectedAlert.phone_number}</span>

            <div className="call-real-actions-row">
              <a
                className="btn-real-tel-dial"
                href={`tel:${String(selectedAlert.phone_number || '').replace(/[^+\d]/g, '')}`}
              >
                <PhoneCall size={15} /> Call Real Phone (tel:)
              </a>
              <button
                type="button"
                className="btn-voip-bridge"
                disabled={bridgingCall}
                onClick={async () => {
                  setBridgingCall(true);
                  setVoipFeedback(null);
                  try {
                    const res = await fetch(`${API_BASE}/sos/${selectedAlert.id}/initiate_call/`, {
                      method: 'POST',
                      headers: authHeaders(token, { 'Content-Type': 'application/json' }),
                      body: JSON.stringify({
                        officer_phone: officerCallbackPhone.trim(),
                        target_phone: selectedAlert.phone_number,
                      }),
                    });
                    const data = await res.json().catch(() => ({}));
                    if (!res.ok) {
                      setVoipFeedback({ type: 'error', text: data.error || 'Call bridge request failed.' });
                    } else if (data.mode === 'voip_bridge') {
                      setVoipFeedback({ type: 'success', text: data.message || `2-way call bridged via ${data.provider}.` });
                      if (data.alert) setSelectedAlert(data.alert);
                    } else {
                      setVoipFeedback({ type: 'info', text: data.error || data.message || 'Use Call Real Phone (device dialer / Phone Link).' });
                    }
                  } catch (e) {
                    setVoipFeedback({ type: 'error', text: 'Network error while starting call bridge.' });
                  } finally {
                    setBridgingCall(false);
                  }
                }}
              >
                {bridgingCall ? 'Bridging...' : telephonyInfo.voip_configured ? `Bridge via ${telephonyInfo.provider}` : 'VoIP Bridge (Fallback)'}
              </button>
            </div>

            <div className="voip-callback-wrap">
              <input
                type="text"
                className="officer-notes-input modal-notes"
                style={{ marginBottom: '4px' }}
                placeholder="Your callback phone for 2-way VoIP bridge..."
                value={officerCallbackPhone}
                onChange={(e) => setOfficerCallbackPhone(e.target.value)}
              />
              <span className="telephony-mode-hint">
                {telephonyInfo.voip_configured
                  ? `Cloud VoIP Active (${telephonyInfo.provider.toUpperCase()})`
                  : 'Device Dialer Active (Phone Link / Cellular) • Add Twilio or Exotel keys on Render for cloud 2-way bridge'}
              </span>
            </div>

            {voipFeedback && (
              <div className={`fir-feedback-banner ${voipFeedback.type === 'success' ? 'success' : 'error'}`} style={{ width: '100%', marginBottom: '8px', textAlign: 'left' }}>
                {voipFeedback.text}
              </div>
            )}

            <div className="call-timer-box">
              {callStatus === 'DIALING' ? (
                <span className="dialing-text">Verification session started...</span>
              ) : (
                <span className="connected-text">
                  Session Timer • {String(Math.floor(callTimer / 60)).padStart(2, '0')}:{String(callTimer % 60).padStart(2, '0')}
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
                  handleOpenDispatchModal();
                }}
              >
                Citizen In Danger - Dispatch Patrol &amp; Set ETA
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
                {selectedAlert.dispatch_eta_minutes && (
                  <>
                    <div><strong>Ground Response Officer:</strong> {selectedAlert.ground_officer_name} ({selectedAlert.ground_officer_phone})</div>
                    <div><strong>Estimated Arrival (ETA):</strong> {selectedAlert.dispatch_eta_minutes} minutes</div>
                  </>
                )}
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
      {showDispatchModal && selectedAlert && (
        <div className="call-modal-overlay">
          <div className="dispatch-modal-box">
            <div className="fir-modal-header">
              <div className="fir-header-left">
                <Car size={22} color="#38bdf8" />
                <div>
                  <h3>DISPATCH GROUND UNIT &amp; SET ETA</h3>
                  <span>Alert #{selectedAlert.id} • {selectedAlert.user_name} ({selectedAlert.phone_number})</span>
                </div>
              </div>
              <button className="btn-close-modal" onClick={() => setShowDispatchModal(false)}>
                <X size={18} />
              </button>
            </div>

            <div className="dispatch-modal-body">
              <label className="dispatch-label">Ground Officer Name (Heading to Scene)</label>
              <input
                type="text"
                className="officer-notes-input dispatch-input"
                placeholder="e.g. PSI Vikram Deshmukh"
                value={groundOfficerName}
                onChange={(e) => setGroundOfficerName(e.target.value)}
              />

              <label className="dispatch-label">Ground Officer Direct Phone (Citizen Can Call)</label>
              <input
                type="text"
                className="officer-notes-input dispatch-input"
                placeholder="e.g. +91 98200 49490"
                value={groundOfficerPhone}
                onChange={(e) => setGroundOfficerPhone(e.target.value)}
              />

              <label className="dispatch-label">Estimated Arrival Time (ETA in Minutes)</label>
              <div className="eta-chips-row">
                {[5, 8, 10, 15, 20].map(m => (
                  <button
                    key={m}
                    type="button"
                    className={`eta-chip ${Number(dispatchEta) === m ? 'active' : ''}`}
                    onClick={() => setDispatchEta(m)}
                  >
                    {m} min
                  </button>
                ))}
                <input
                  type="number"
                  min={1}
                  max={180}
                  className="officer-notes-input eta-custom-input"
                  value={dispatchEta}
                  onChange={(e) => setDispatchEta(e.target.value)}
                />
              </div>

              <label className="dispatch-label">Dispatch Remarks (Optional)</label>
              <input
                type="text"
                className="officer-notes-input dispatch-input"
                placeholder="e.g. PCR Van #4 departing from Wakad chowky..."
                value={dispatchNotes}
                onChange={(e) => setDispatchNotes(e.target.value)}
              />

              {actionError && (
                <div className="fir-feedback-banner error">⚠️ {actionError}</div>
              )}
            </div>

            <div className="fir-modal-actions">
              <button className="btn-send-fir" onClick={handleConfirmDispatch}>
                <Car size={15} /> Confirm Dispatch &amp; Notify Citizen
              </button>
              <button className="btn-done" onClick={() => setShowDispatchModal(false)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
      {showAuditModal && selectedAlert && (
        <div
          className="call-modal-overlay"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAuditModal(false);
          }}
        >
          <div className="audit-modal-box">
            <div className="fir-modal-header">
              <div className="fir-header-left">
                <History size={22} color="#38bdf8" />
                <div>
                  <h3>LEGAL AUDIT TRAIL &amp; OFFICER RESPONSIBILITY LOG</h3>
                  <span>Incident Dossier #{selectedAlert.id} • {selectedAlert.user_name} ({selectedAlert.phone_number})</span>
                </div>
              </div>
              <button className="btn-close-modal" onClick={() => setShowAuditModal(false)} aria-label="Close Audit Log">
                <X size={18} />
              </button>
            </div>

            <div className="audit-modal-meta-bar">
              <span>
                Accountable Officer:{' '}
                <strong>{selectedAlert.officer_name || 'Unclaimed'}</strong>
                {selectedAlert.officer_badge ? ` (${selectedAlert.officer_badge})` : ''}
              </span>
              <span className="audit-meta-count">
                {selectedAlert.audit_logs?.length || 0} logged event{(selectedAlert.audit_logs?.length || 0) === 1 ? '' : 's'} • Latest first
              </span>
            </div>

            {selectedAlert.latitude != null && selectedAlert.longitude != null && (
              <div className="audit-location-strip">
                <span>
                  📍 <strong>Incident Location:</strong>{' '}
                  {Number(selectedAlert.latitude).toFixed(5)}, {Number(selectedAlert.longitude).toFixed(5)}
                  {selectedAlert.district_name || selectedAlert.district_code
                    ? ` • ${selectedAlert.district_name || selectedAlert.district_code}`
                    : ''}
                  {(selectedAlert.status === 'RESOLVED' || selectedAlert.status === 'FALSE_ALARM')
                    ? ' (Hidden from live map — case closed)'
                    : ''}
                </span>
                <a
                  href={`https://maps.google.com/?q=${Number(selectedAlert.latitude).toFixed(5)},${Number(selectedAlert.longitude).toFixed(5)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="audit-maps-link"
                >
                  Open in Maps ↗
                </a>
              </div>
            )}

            <div className="audit-modal-list">
              {selectedAlert.audit_logs && selectedAlert.audit_logs.length > 0 ? (
                [...selectedAlert.audit_logs].reverse().map(log => (
                  <div key={log.id} className="audit-modal-entry">
                    <div className="audit-modal-entry-top">
                      <span className="audit-time">{formatDateTime(log.timestamp)}</span>
                      <span className="audit-action-pill">{log.action_type}</span>
                    </div>
                    <div className="audit-modal-entry-body">
                      <span className="audit-officer">[{log.officer_badge} - {log.officer_name}]</span>{' '}
                      <span className="audit-notes">{log.remarks}</span>
                    </div>
                  </div>
                ))
              ) : (
                <div className="audit-entry empty">
                  No official actions recorded yet. Ingested from mobile beacon.
                </div>
              )}
            </div>

            <div className="fir-modal-actions">
              <button className="btn-done" onClick={() => setShowAuditModal(false)}>
                Close Log
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
