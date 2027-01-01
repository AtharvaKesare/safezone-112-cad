import React, { useState, useEffect, useRef } from 'react';
import { 
  StyleSheet, 
  Text, 
  View, 
  TouchableOpacity, 
  TextInput,
  StatusBar, 
  Alert,
  Vibration,
  Modal,
  ScrollView,
  ActivityIndicator,
  Linking,
  Dimensions,
  Platform
} from 'react-native';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { Accelerometer } from 'expo-sensors';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useAudioPlayer, setAudioModeAsync } from 'expo-audio';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {}

const { width } = Dimensions.get('window');

// Default Active Gateway (supports local LAN IP or full https:// cloud URL via EXPO_PUBLIC_API_URL)
const DEFAULT_SERVER_IP = (process.env.EXPO_PUBLIC_API_URL || '').trim() || '10.11.202.85';

function buildApiBase(serverInput) {
  let raw = String(serverInput || DEFAULT_SERVER_IP).trim().replace(/\/+$/, '');
  if (!raw) raw = DEFAULT_SERVER_IP;
  // Already a full http(s) URL (e.g. https://safezone-api.onrender.com or https://.../api)
  if (/^https?:\/\//i.test(raw)) {
    return raw.toLowerCase().endsWith('/api') ? raw : `${raw}/api`;
  }
  // Bare cloud hostname (e.g. safezone-api.onrender.com) -> HTTPS
  if (/[a-zA-Z]/.test(raw) && raw.includes('.') && !raw.includes(':')) {
    return `https://${raw}/api`;
  }
  // Bare local IPv4 address (e.g. 10.11.202.85) -> HTTP :8000
  if (raw.includes(':')) {
    return `http://${raw}/api`;
  }
  return `http://${raw}:8000/api`;
}

function formatGatewayLabel(serverInput) {
  return buildApiBase(serverInput).replace(/\/api$/i, '');
}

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

export default function App() {
  return (
    <SafeAreaProvider>
      <SurakshaApp />
    </SafeAreaProvider>
  );
}

function SurakshaApp() {
  const insets = useSafeAreaInsets();

  // Navigation Tabs: 'SOS', 'GUARDIANS', 'RADAR', 'SETTINGS'
  const [activeTab, setActiveTab] = useState('SOS');

  // Citizen Profile & Network
  const [userName, setUserName] = useState('');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [userCity, setUserCity] = useState('');
  const [serverIp, setServerIp] = useState(DEFAULT_SERVER_IP);
  const [isProfileSet, setIsProfileSet] = useState(false);
  const [profileChecked, setProfileChecked] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showServerAdvanced, setShowServerAdvanced] = useState(false);

  // Mandatory 2 Guardians (+ optional 3rd) during first-time account creation
  const [setupG1Name, setSetupG1Name] = useState('');
  const [setupG1Phone, setSetupG1Phone] = useState('');
  const [setupG1Relation, setSetupG1Relation] = useState('Parent');
  const [setupG2Name, setSetupG2Name] = useState('');
  const [setupG2Phone, setSetupG2Phone] = useState('');
  const [setupG2Relation, setSetupG2Relation] = useState('Sibling');
  const [setupG3Name, setSetupG3Name] = useState('');
  const [setupG3Phone, setSetupG3Phone] = useState('');
  const [setupG3Relation, setSetupG3Relation] = useState('Friend');
  const [lastGuardianDispatch, setLastGuardianDispatch] = useState(null);
  const [lastSosMessage, setLastSosMessage] = useState('');

  // 5 Emergency Guardians / Contacts
  const [guardians, setGuardians] = useState([]);
  const [showAddGuardianModal, setShowAddGuardianModal] = useState(false);
  const [guardianName, setGuardianName] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [guardianRelation, setGuardianRelation] = useState('Parent');

  // Live GPS Location & Address
  const [location, setLocation] = useState(null);
  const [addressText, setAddressText] = useState('Acquiring high-precision GPS lock...');
  const [isLocating, setIsLocating] = useState(true);

  // AI Neighborhood Safety Radar State
  const [aiRiskData, setAiRiskData] = useState(null);
  const [nearbyZones, setNearbyZones] = useState([]);
  const [loadingRadar, setLoadingRadar] = useState(false);

  // SOS Distress State & Live Police Status
  const [sosStatus, setSosStatus] = useState('IDLE'); // 'IDLE', 'SENDING', 'SENT', 'ERROR'
  const [lastAlertId, setLastAlertId] = useState(null);
  const [lastAlertCreatedAt, setLastAlertCreatedAt] = useState(null);
  const [policeStatusBadge, setPoliceStatusBadge] = useState(null);
  const [gatewayOnline, setGatewayOnline] = useState(null); // null | true | false

  // Official Police FIR Records received directly from CAD Portal
  const [firRecords, setFirRecords] = useState([]);
  const [selectedFir, setSelectedFir] = useState(null);

  // Visual Strobe, Torch, Siren & Fake Call State
  const [isSirenActive, setIsSirenActive] = useState(false);
  const [pushStatus, setPushStatus] = useState('Not initialized yet');
  const [serverStrobeLocked, setServerStrobeLocked] = useState(false);
  const [strobeOwnerLabel, setStrobeOwnerLabel] = useState('');
  const [strobeFlashOn, setStrobeFlashOn] = useState(false);
  const [dispatchInfo, setDispatchInfo] = useState(null); // { eta, officerName, officerPhone, dispatchedAt }
  const [showFakeCallModal, setShowFakeCallModal] = useState(false);
  const [fakeCallTimer, setFakeCallTimer] = useState(0);
  const [isFakeCallActive, setIsFakeCallActive] = useState(false);
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();
  const sirenPlayer = useAudioPlayer(require('./assets/siren.wav'));

  // =========================================================================
  // LIVE REFS (SOLVES JAVASCRIPT CLOSURE STALE STATE IN SENSORS)
  // =========================================================================
  const userNameRef = useRef('');
  const phoneNumberRef = useRef('');
  const userCityRef = useRef('');
  const locationRef = useRef(null);
  const addressTextRef = useRef('');
  const serverIpRef = useRef(DEFAULT_SERVER_IP);
  const lastAlertIdRef = useRef(null);
  const lastPoliceStatusRef = useRef('PENDING');
  const sosStatusRef = useRef('IDLE');
  const locationWatcherRef = useRef(null);
  const seenFirKeysRef = useRef(new Set());
  const firStorageLoadedRef = useRef(false);

  // Keep refs synchronized on every render
  userNameRef.current = userName;
  phoneNumberRef.current = phoneNumber;
  userCityRef.current = userCity;
  locationRef.current = location;
  addressTextRef.current = addressText;
  serverIpRef.current = serverIp;
  lastAlertIdRef.current = lastAlertId;
  sosStatusRef.current = sosStatus;

  // Anti-False-Alarm Shake Sensor Refs
  const shakeCountRef = useRef(0);
  const lastShakeTimeRef = useRef(0);
  const isCooldownRef = useRef(false);
  const lastAccelMagRef = useRef(1.0);
  const startupGracePeriodRef = useRef(Date.now() + 3000); // 3.0s startup grace

  const checkGatewayHealth = async (ipOverride = null) => {
    const apiBase = buildApiBase(ipOverride || serverIpRef.current);
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 6000);
      const res = await fetch(`${apiBase}/districts/`, { signal: controller.signal });
      clearTimeout(timer);
      setGatewayOnline(res.ok);
    } catch (e) {
      setGatewayOnline(false);
    }
  };

  // 1. Initial Loaders
  useEffect(() => {
    loadSettings().then(() => {
      loadGuardians();
      checkGatewayHealth();
    });
    startLocationEngine();
    const cleanupShake = initSmartShakeSensor();

    let notifResponseSub = null;
    try {
      notifResponseSub = Notifications.addNotificationResponseReceivedListener(async (response) => {
        try {
          const data = response?.notification?.request?.content?.data || {};
          if (data.type === 'FIR_RECEIVED' && data.alert_id) {
            const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
            const res = await fetch(`${buildApiBase(activeIp)}/sos/${data.alert_id}/`);
            if (res.ok) {
              const firItem = await res.json();
              setSelectedFir(firItem);
            }
          } else if (data.type === 'GUARDIAN_SOS' && data.maps_url) {
            Linking.openURL(data.maps_url).catch(() => {});
          }
        } catch (e) {}
      });
    } catch (e) {}

    return () => {
      cleanupShake && cleanupShake();
      notifResponseSub?.remove?.();
      if (locationWatcherRef.current) {
        locationWatcherRef.current.remove();
        locationWatcherRef.current = null;
      }
      Vibration.cancel();
    };
  }, []);

  // Register Expo Push token when citizen profile is active (safe no-op in Android Expo Go)
  const registerDevicePushToken = async (phoneOverride = null, ipOverride = null) => {
    const phone = (phoneOverride || phoneNumberRef.current || '').trim();
    const activeIp = ipOverride || serverIpRef.current || DEFAULT_SERVER_IP;
    if (!phone || phone.replace(/[^0-9]/g, '').length < 7) return;

    const isExpoGoAndroid =
      Platform.OS === 'android' &&
      (Constants?.executionEnvironment === 'storeClient' || Constants?.appOwnership === 'expo');
    if (isExpoGoAndroid) {
      setPushStatus('Active via live polling (Expo Go limits remote push; full push enabled in APK)');
      return;
    }
    if (!Device.isDevice) {
      setPushStatus('Simulator/emulator detected (physical device required for push)');
      return;
    }

    try {
      if (Platform.OS === 'android') {
        await Notifications.setNotificationChannelAsync('safezone-emergency', {
          name: 'SafeZone Emergency Alerts',
          importance: Notifications.AndroidImportance.MAX,
          vibrationPattern: [0, 350, 120, 350],
          lightColor: '#ef4444',
        });
      }

      const existing = await Notifications.getPermissionsAsync();
      let finalStatus = existing.status;
      if (finalStatus !== 'granted') {
        const req = await Notifications.requestPermissionsAsync();
        finalStatus = req.status;
      }
      if (finalStatus !== 'granted') {
        setPushStatus('Notification permission denied in OS settings');
        return;
      }

      const projectId =
        Constants?.expoConfig?.extra?.eas?.projectId || Constants?.easConfig?.projectId || undefined;
      if (!projectId) {
        setPushStatus('Pending EAS project ID (run eas init / eas build for standalone APK)');
        return;
      }

      const tokenRes = await Notifications.getExpoPushTokenAsync({ projectId });
      const expoToken = tokenRes?.data || '';
      if (!expoToken) {
        setPushStatus('Could not obtain Expo Push Token');
        return;
      }

      const resp = await fetch(`${buildApiBase(activeIp)}/push/register/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number: phone,
          expo_push_token: expoToken,
          platform: Platform.OS,
          device_label: Device.modelName || Platform.OS,
        }),
      });
      if (resp.ok) {
        setPushStatus('Connected (Instant Expo Push enabled)');
      } else {
        setPushStatus('Token obtained; backend registration failed');
      }
    } catch (e) {
      setPushStatus('Live polling fallback (push unavailable in this build)');
    }
  };

  const serverStrobeLockedRef = useRef(false);
  const cameraPermAskedRef = useRef(false);
  serverStrobeLockedRef.current = serverStrobeLocked;

  // Configure loud siren audio playback + blinking screen/torch + continuous vibration while strobe active
  useEffect(() => {
    try {
      setAudioModeAsync({ playsInSilentMode: true, shouldPlayInBackground: false }).catch(() => {});
    } catch (e) {}
  }, []);

  useEffect(() => {
    if (!isSirenActive) {
      setStrobeFlashOn(false);
      try {
        sirenPlayer.pause();
        sirenPlayer.seekTo(0);
      } catch (e) {}
      Vibration.cancel();
      return undefined;
    }

    if (!cameraPermission?.granted && !cameraPermAskedRef.current) {
      cameraPermAskedRef.current = true;
      requestCameraPermission().catch(() => {});
    }
    try {
      sirenPlayer.loop = true;
      sirenPlayer.play();
    } catch (e) {}
    Vibration.vibrate([0, 350, 120, 350, 120, 500], true);
    const flashTimer = setInterval(() => setStrobeFlashOn(prev => !prev), 260);
    return () => {
      clearInterval(flashTimer);
      try { sirenPlayer.pause(); } catch (e) {}
      Vibration.cancel();
    };
  }, [isSirenActive]);

  // 2. Fetch AI Risk & Safety Zones when entering Radar tab
  useEffect(() => {
    if (activeTab === 'RADAR') {
      fetchRadarAnalytics();
    }
  }, [activeTab, location, serverIp]);

  // 3. Robust Real-Time Police Status Polling (Resolves, Dispatches, False Alarms)
  useEffect(() => {
    let syncInterval;

    const pollPoliceStatus = async () => {
      const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
      let alertId = lastAlertIdRef.current;

      // Load persisted seen FIR keys once so restarts don't re-alert old FIRs
      if (!firStorageLoadedRef.current) {
        try {
          const savedKeys = await AsyncStorage.getItem('@seen_fir_keys');
          if (savedKeys) {
            const parsed = JSON.parse(savedKeys);
            if (Array.isArray(parsed)) {
              seenFirKeysRef.current = new Set(parsed);
            }
          }
        } catch (e) {}
        firStorageLoadedRef.current = true;
      }

      // Always sync citizen alerts by phone so FIRs sent after resolution still arrive immediately
      if (phoneNumberRef.current) {
        try {
          const cleanDigits = (phoneNumberRef.current || '').replace(/[^0-9]/g, '');
          if (cleanDigits.length >= 7) {
            const res = await fetch(`${buildApiBase(activeIp)}/sos/?phone_number=${encodeURIComponent(cleanDigits.slice(-10))}`);
            if (res.ok) {
              setGatewayOnline(true);
              const list = await res.json();
              if (Array.isArray(list)) {
                if (!alertId && list.length > 0) {
                  const latest = list[0];
                  if (latest.status === 'PENDING' || latest.status === 'CALLING' || latest.status === 'CONFIRMED_DISPATCH') {
                    alertId = latest.id;
                    setLastAlertId(latest.id);
                    setLastAlertCreatedAt(latest.created_at || null);
                    lastAlertIdRef.current = latest.id;
                    setSosStatus('SENT');
                  }
                }

                // Detect newly registered / resent Official FIRs for this citizen
                const withFir = list.filter(item => Boolean(item.fir_sent_at));
                setFirRecords(withFir);
                let newlyArrived = null;
                for (const item of withFir) {
                  const firKey = `${item.id}:${item.fir_sent_at}`;
                  if (!seenFirKeysRef.current.has(firKey)) {
                    seenFirKeysRef.current.add(firKey);
                    if (!newlyArrived) newlyArrived = item;
                  }
                }
                if (newlyArrived) {
                  try {
                    const recentKeys = Array.from(seenFirKeysRef.current).slice(-50);
                    await AsyncStorage.setItem('@seen_fir_keys', JSON.stringify(recentKeys));
                  } catch (e) {}
                  Vibration.vibrate([0, 400, 150, 400]);
                  Alert.alert(
                    '📄 Official Police FIR Received',
                    `FIR No: ${newlyArrived.fir_number || `#${newlyArrived.id}`}\nStation: ${newlyArrived.fir_station || newlyArrived.district_name || 'Police Control Desk'}\nOfficer: ${newlyArrived.fir_officer_name || newlyArrived.officer_name || 'Duty Officer'} (${newlyArrived.fir_officer_badge || newlyArrived.officer_badge || 'CAD'})\nSOS Date & Time: ${formatDateTime(newlyArrived.created_at)}\nFIR Sent: ${formatDateTime(newlyArrived.fir_sent_at)}\n\n${newlyArrived.fir_remarks || 'Official incident report has been registered.'}`,
                    [
                      { text: 'Later', style: 'cancel' },
                      { text: 'View FIR', onPress: () => setSelectedFir(newlyArrived) },
                    ]
                  );
                }
              }
            }
          }
        } catch (e) {}
      }

      if (!alertId) return;

      try {
        const res = await fetch(`${buildApiBase(activeIp)}/sos/${alertId}/`);
        if (res.ok) {
          setGatewayOnline(true);
          const data = await res.json();
          if (data.created_at) setLastAlertCreatedAt(data.created_at);

          // Sync Ground Officer Dispatch & ETA info
          if (data.dispatch_eta_minutes || data.ground_officer_name || data.ground_officer_phone) {
            setDispatchInfo({
              eta: data.dispatch_eta_minutes || null,
              officerName: data.ground_officer_name || data.officer_name || 'Response Unit',
              officerPhone: data.ground_officer_phone || '',
              dispatchedAt: data.dispatched_at || null,
            });
          } else if (data.status === 'RESOLVED' || data.status === 'FALSE_ALARM') {
            setDispatchInfo(null);
          }

          // Sync Officer-Controlled Strobe, Siren, Torch & Vibration Alert
          if (data.strobe_active) {
            const ownerText = data.officer_name
              ? `${data.officer_name} (${data.officer_badge || 'CAD'})`
              : 'Handling Police Officer';
            setStrobeOwnerLabel(ownerText);
            if (!serverStrobeLockedRef.current) {
              setServerStrobeLocked(true);
              serverStrobeLockedRef.current = true;
              setIsSirenActive(true);
              Alert.alert(
                '🚨 STROBE, SIREN & FLASH ACTIVATED',
                `Locator beacon is now ACTIVE (triggered by ${data.strobe_triggered_by || ownerText}).\n\nYour screen, flashlight, siren & vibration stay active to help police locate you.\nOnly the handling officer (${ownerText}) can turn it off.`,
                [{ text: 'Understood' }]
              );
            }
          } else if (serverStrobeLockedRef.current && !data.strobe_active) {
            setServerStrobeLocked(false);
            serverStrobeLockedRef.current = false;
            setStrobeOwnerLabel('');
            setIsSirenActive(false);
            Vibration.cancel();
            Alert.alert('Strobe Alert Stopped', 'The handling officer has turned off the strobe alert.');
          }

          const prevStatus = lastPoliceStatusRef.current;
          const currentStatus = data.status;

          if (currentStatus !== prevStatus) {
            lastPoliceStatusRef.current = currentStatus;

            // 1. PATROL DISPATCHED TRANSITION
            if (currentStatus === 'CONFIRMED_DISPATCH') {
              Vibration.vibrate([0, 500, 200, 500, 200, 500]);
              const gName = data.ground_officer_name || data.officer_name || 'Quick Response Unit';
              const gPhone = data.ground_officer_phone || '';
              const etaTxt = data.dispatch_eta_minutes ? `${data.dispatch_eta_minutes} min` : 'En route';
              setPoliceStatusBadge(`🚓 PATROL DISPATCHED • ETA ${etaTxt} (${gName})`);
              const btns = [{ text: 'OK' }];
              if (gPhone) {
                btns.unshift({
                  text: '📞 Call Officer',
                  onPress: () => Linking.openURL(`tel:${gPhone.replace(/[^+\d]/g, '')}`).catch(() => {}),
                });
              }
              Alert.alert(
                '🚓 POLICE PATROL DISPATCHED!',
                `Ground Officer: ${gName}\n${gPhone ? `Officer Phone: ${gPhone}\n` : ''}Estimated Arrival (ETA): ${etaTxt}\nHandling Desk: ${data.officer_name || 'Inspector'} (${data.officer_badge || 'HQ'})\nReported: ${formatDateTime(data.created_at)}\n\nRemain in a safe, visible location.`,
                btns
              );
            }

            // 2. CALLING TRANSITION
            else if (currentStatus === 'CALLING') {
              setPoliceStatusBadge(`📞 POLICE CALLING CITIZEN (${data.officer_name || 'Officer'})`);
              Alert.alert(
                '📞 Police Verification Call Inbound',
                `Duty Officer [${data.officer_name || 'Dispatcher'}] is dialing your mobile (${data.phone_number}) to verify your safety status. Please answer immediately.`,
                [{ text: 'OK' }]
              );
            }

            // 3. FALSE ALARM TRANSITION
            else if (currentStatus === 'FALSE_ALARM') {
              setSosStatus('IDLE');
              setLastAlertId(null);
              setLastAlertCreatedAt(null);
              setDispatchInfo(null);
              lastAlertIdRef.current = null;
              setPoliceStatusBadge(null);
              lastPoliceStatusRef.current = 'IDLE';
              Alert.alert(
                '⚠️ Alert Cleared: False Alarm',
                `Duty Officer [${data.officer_name || 'Dispatcher'}] marked accidental trigger. Distress beacon has been cleared and reset.`,
                [{ text: 'Acknowledged' }]
              );
            }

            // 4. RESOLVED TRANSITION
            else if (currentStatus === 'RESOLVED') {
              setSosStatus('IDLE');
              setLastAlertId(null);
              setLastAlertCreatedAt(null);
              setDispatchInfo(null);
              lastAlertIdRef.current = null;
              setPoliceStatusBadge(null);
              lastPoliceStatusRef.current = 'IDLE';
              Alert.alert(
                '🟢 Emergency Case Resolved',
                `Duty Officer [${data.officer_name || 'Dispatcher'}] confirmed patrol arrived and citizen is safe. Distress beacon has been closed.`,
                [{ text: 'All Clear' }]
              );
            }
          }
        }
      } catch (e) {
        // Silent catch for background poll
      }
    };

    syncInterval = setInterval(pollPoliceStatus, 2000);
    return () => clearInterval(syncInterval);
  }, []);

  // 4. Fake Call Timer
  useEffect(() => {
    let timer;
    if (isFakeCallActive) {
      timer = setInterval(() => setFakeCallTimer(prev => prev + 1), 1000);
    }
    return () => clearInterval(timer);
  }, [isFakeCallActive]);

  // --- Settings & Guardians Storage ---
  const loadSettings = async () => {
    try {
      const storedName = await AsyncStorage.getItem('@user_name');
      const storedPhone = await AsyncStorage.getItem('@user_phone');
      const storedCity = await AsyncStorage.getItem('@user_city');
      const storedIp = await AsyncStorage.getItem('@server_ip');

      // Preserve cloud HTTPS URLs, custom hostnames, or active local LAN IPs
      const isCloudOrCustom = storedIp && (/^https?:\/\//i.test(storedIp) || /[a-zA-Z]/.test(storedIp));
      if (storedIp && (isCloudOrCustom || storedIp.startsWith('10.11.') || storedIp === DEFAULT_SERVER_IP)) {
        setServerIp(storedIp);
        serverIpRef.current = storedIp;
      } else {
        setServerIp(DEFAULT_SERVER_IP);
        serverIpRef.current = DEFAULT_SERVER_IP;
        await AsyncStorage.setItem('@server_ip', DEFAULT_SERVER_IP);
      }

      if (storedCity) {
        setUserCity(storedCity);
        userCityRef.current = storedCity;
      }

      if (storedName && storedPhone) {
        setUserName(storedName);
        setPhoneNumber(storedPhone);
        userNameRef.current = storedName;
        phoneNumberRef.current = storedPhone;
        setIsProfileSet(true);
        registerDevicePushToken(storedPhone, serverIpRef.current);
      } else {
        // First-time user: require real account registration (no demo auto-login)
        setIsProfileSet(false);
        setShowEditModal(true);
      }
    } catch (e) {
      console.log('Error loading settings', e);
      setIsProfileSet(false);
      setShowEditModal(true);
    } finally {
      setProfileChecked(true);
    }
  };

  const saveSettings = async (name, phone, ip, city = '') => {
    const cleanName = (name || '').trim();
    const cleanPhone = (phone || '').trim();
    const cleanCity = (city || '').trim();
    const phoneDigits = cleanPhone.replace(/[^0-9]/g, '');

    if (!cleanName || cleanName.length < 2) {
      Alert.alert('Full Name Required', 'Please enter your full name to register your safety profile.');
      return;
    }
    if (phoneDigits.length < 10) {
      Alert.alert('Valid Mobile Number Required', 'Please enter a valid 10-digit mobile number.');
      return;
    }

    const wasNewUser = !isProfileSet;
    const myTail = phoneDigits.slice(-10);

    // Mandatory 2 guardians (with optional 3rd slot) during account creation
    let signupGuardians = [];
    if (wasNewUser) {
      const slots = [
        { num: 1, name: setupG1Name.trim(), phone: setupG1Phone.trim(), relation: setupG1Relation.trim() || 'Parent', required: true },
        { num: 2, name: setupG2Name.trim(), phone: setupG2Phone.trim(), relation: setupG2Relation.trim() || 'Sibling', required: true },
        { num: 3, name: setupG3Name.trim(), phone: setupG3Phone.trim(), relation: setupG3Relation.trim() || 'Friend', required: false },
      ];
      const seenTails = new Set([myTail]);
      for (const s of slots) {
        const sDigits = s.phone.replace(/[^0-9]/g, '');
        if (!s.required && !s.name && !s.phone) continue;
        if (!s.name || s.name.length < 2) {
          Alert.alert(
            `Guardian ${s.num} Required`,
            `Please enter Guardian ${s.num}'s full name. At least 2 emergency guardians are mandatory so your live GPS SOS alert reaches trusted contacts.`
          );
          return;
        }
        if (sDigits.length < 10) {
          Alert.alert(
            `Guardian ${s.num} Number Invalid`,
            `Please enter a valid 10-digit mobile number for Guardian ${s.num} (${s.name}).`
          );
          return;
        }
        const tail = sDigits.slice(-10);
        if (seenTails.has(tail)) {
          Alert.alert(
            'Duplicate Phone Number',
            `Guardian ${s.num}'s mobile number must be different from your own number and from other guardians.`
          );
          return;
        }
        seenTails.add(tail);
        signupGuardians.push({
          id: `${Date.now()}_${s.num}`,
          name: s.name,
          phone: s.phone,
          relation: s.relation,
        });
      }
    }

    const cleanIp = (ip || '').trim() || DEFAULT_SERVER_IP;
    await AsyncStorage.setItem('@user_name', cleanName);
    await AsyncStorage.setItem('@user_phone', cleanPhone);
    await AsyncStorage.setItem('@user_city', cleanCity);
    await AsyncStorage.setItem('@server_ip', cleanIp);

    setUserName(cleanName);
    setPhoneNumber(cleanPhone);
    setUserCity(cleanCity);
    setServerIp(cleanIp);
    userNameRef.current = cleanName;
    phoneNumberRef.current = cleanPhone;
    userCityRef.current = cleanCity;
    serverIpRef.current = cleanIp;

    // Sync all 2–3 mandatory signup guardians to backend & local storage
    if (wasNewUser && signupGuardians.length > 0) {
      for (const g of signupGuardians) {
        const backendId = await syncGuardianToBackend(g);
        if (backendId) g.backendId = backendId;
      }
      setGuardians(signupGuardians);
      await AsyncStorage.setItem('@emergency_contacts', JSON.stringify(signupGuardians));
      setSetupG1Name('');
      setSetupG1Phone('');
      setSetupG1Relation('Parent');
      setSetupG2Name('');
      setSetupG2Phone('');
      setSetupG2Relation('Sibling');
      setSetupG3Name('');
      setSetupG3Phone('');
      setSetupG3Relation('Friend');
    }

    setIsProfileSet(true);
    setShowEditModal(false);
    setShowServerAdvanced(false);
    checkGatewayHealth(cleanIp);
    registerDevicePushToken(cleanPhone, cleanIp);
    Alert.alert(
      wasNewUser ? 'Welcome to SafeZone!' : 'Profile Updated',
      wasNewUser
        ? `Your citizen account is active.\n\nName: ${cleanName}\nMobile: ${cleanPhone}${cleanCity ? `\nCity: ${cleanCity}` : ''}\nEmergency Guardians: ${signupGuardians.length} registered & synced\n\nPress SOS or shake your phone 3 times to alert Police 112 CAD and your guardians with live GPS.`
        : `Name: ${cleanName}\nMobile: ${cleanPhone}\nGateway: ${formatGatewayLabel(cleanIp)}`
    );
  };

  const syncGuardianToBackend = async (guardian) => {
    const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
    const cPhone = phoneNumberRef.current;
    if (!cPhone) return null;
    try {
      const res = await fetch(`${buildApiBase(activeIp)}/contacts/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          citizen_phone: cPhone,
          name: guardian.name,
          phone_number: guardian.phone,
          relationship: guardian.relation || 'Guardian',
          is_primary: true,
        }),
      });
      if (res.ok) {
        const created = await res.json();
        return created.id;
      }
    } catch (e) {}
    return null;
  };

  const loadGuardians = async () => {
    try {
      const stored = await AsyncStorage.getItem('@emergency_contacts');
      if (!stored) {
        setGuardians([]);
        return;
      }
      const list = JSON.parse(stored);
      setGuardians(list);
      for (const g of list) {
        if (!g.backendId && phoneNumberRef.current) {
          const bid = await syncGuardianToBackend(g);
          if (bid) g.backendId = bid;
        }
      }
      await AsyncStorage.setItem('@emergency_contacts', JSON.stringify([...list]));
      setGuardians([...list]);
    } catch (e) {
      console.log('Error loading guardians', e);
    }
  };

  const addGuardian = async () => {
    if (!guardianName.trim() || !guardianPhone.trim()) {
      Alert.alert('Required Fields', 'Please enter guardian name and phone number.');
      return;
    }
    if (guardians.length >= 5) {
      Alert.alert('Limit Reached', 'You can register up to 5 Emergency Guardians.');
      return;
    }

    const newGuardian = {
      id: Date.now().toString(),
      name: guardianName.trim(),
      phone: guardianPhone.trim(),
      relation: guardianRelation.trim(),
    };
    const backendId = await syncGuardianToBackend(newGuardian);
    if (backendId) newGuardian.backendId = backendId;

    const updated = [...guardians, newGuardian];
    setGuardians(updated);
    await AsyncStorage.setItem('@emergency_contacts', JSON.stringify(updated));

    setGuardianName('');
    setGuardianPhone('');
    setShowAddGuardianModal(false);
    Alert.alert('Guardian Added', `${newGuardian.name} registered & synced. Total: ${updated.length}/5 Guardians.`);
  };

  const removeGuardian = async (id) => {
    if (guardians.length <= 2) {
      Alert.alert(
        'Minimum 2 Guardians Required',
        'For your safety, at least 2 emergency guardians must stay registered. Add a replacement guardian first before removing this one.'
      );
      return;
    }
    const target = guardians.find(g => g.id === id);
    if (target?.backendId) {
      const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
      try {
        await fetch(`${buildApiBase(activeIp)}/contacts/${target.backendId}/`, { method: 'DELETE' });
      } catch (e) {}
    }
    const updated = guardians.filter(g => g.id !== id);
    setGuardians(updated);
    await AsyncStorage.setItem('@emergency_contacts', JSON.stringify(updated));
  };

  const handleLogout = () => {
    Alert.alert(
      'Switch Citizen Account',
      'Sign out of this profile so a new citizen can register on this phone?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Switch Account',
          style: 'destructive',
          onPress: async () => {
            await AsyncStorage.multiRemove([
              '@user_name',
              '@user_phone',
              '@user_city',
              '@emergency_contacts',
              '@seen_fir_keys',
            ]);
            setUserName('');
            setPhoneNumber('');
            setUserCity('');
            setGuardians([]);
            setFirRecords([]);
            setSelectedFir(null);
            seenFirKeysRef.current = new Set();
            userNameRef.current = '';
            phoneNumberRef.current = '';
            userCityRef.current = '';
            setIsProfileSet(false);
            setSosStatus('IDLE');
            sosStatusRef.current = 'IDLE';
            setLastAlertId(null);
            setLastAlertCreatedAt(null);
            lastAlertIdRef.current = null;
            setPoliceStatusBadge(null);
            lastPoliceStatusRef.current = 'IDLE';
            setShowServerAdvanced(false);
            setShowEditModal(true);
          }
        }
      ]
    );
  };

  // --- Real-time High-Precision GPS Engine ---
  const startLocationEngine = async () => {
    try {
      let { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        setAddressText('GPS Permission Denied. Please enable location.');
        setIsLocating(false);
        return;
      }

      // Fast initial lock
      let lastKnown = await Location.getLastKnownPositionAsync({});
      if (lastKnown && lastKnown.coords) {
        setLocation(lastKnown.coords);
        locationRef.current = lastKnown.coords;
        reverseGeocodeCoords(lastKnown.coords.latitude, lastKnown.coords.longitude);
      }

      // Continuous high-accuracy position watcher
      const watcher = await Location.watchPositionAsync(
        {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 2500,
          distanceInterval: 4,
        },
        (newLoc) => {
          if (newLoc && newLoc.coords) {
            setLocation(newLoc.coords);
            locationRef.current = newLoc.coords;
            reverseGeocodeCoords(newLoc.coords.latitude, newLoc.coords.longitude);
            setIsLocating(false);
          }
        }
      );

      locationWatcherRef.current = watcher;
    } catch (err) {
      console.warn('GPS Engine error:', err);
      setIsLocating(false);
    }
  };

  const reverseGeocodeCoords = async (lat, lng) => {
    try {
      let results = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lng });
      if (results && results.length > 0) {
        const item = results[0];
        const parts = [
          item.name,
          item.street,
          item.district || item.subregion,
          item.city || item.region
        ].filter(Boolean);
        const fullAddr = parts.join(', ');
        setAddressText(fullAddr);
        addressTextRef.current = fullAddr;
      } else {
        const fallback = `Lat: ${lat.toFixed(5)}, Lng: ${lng.toFixed(5)}`;
        setAddressText(fallback);
        addressTextRef.current = fallback;
      }
    } catch (e) {
      const fallback = `GPS: ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
      setAddressText(fallback);
      addressTextRef.current = fallback;
    }
  };

  // --- Smart Anti-False-Alarm Shake Detection (Always uses Live Refs) ---
  const initSmartShakeSensor = () => {
    const VIOLENT_JERK_THRESHOLD = 2.4;

    const subscription = Accelerometer.addListener(data => {
      if (Date.now() < startupGracePeriodRef.current) return;
      if (isCooldownRef.current) return;

      const { x, y, z } = data;
      const currentMag = Math.sqrt(x * x + y * y + z * z);
      const jerk = Math.abs(currentMag - lastAccelMagRef.current);
      lastAccelMagRef.current = currentMag;

      if (jerk > VIOLENT_JERK_THRESHOLD) {
        const now = Date.now();
        if (now - lastShakeTimeRef.current < 1600) {
          shakeCountRef.current += 1;
        } else {
          shakeCountRef.current = 1;
        }
        lastShakeTimeRef.current = now;

        if (shakeCountRef.current >= 3) {
          shakeCountRef.current = 0;
          isCooldownRef.current = true;
          // Trigger with live refs
          triggerSOS('Emergency Shake Gesture (Triple Violent Jerk)');
          setTimeout(() => {
            isCooldownRef.current = false;
          }, 8000);
        }
      }
    });

    Accelerometer.setUpdateInterval(75);
    return () => subscription && subscription.remove();
  };

  // --- AI Neighborhood Radar & Safe Zones ---
  const fetchRadarAnalytics = async () => {
    setLoadingRadar(true);
    const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
    try {
      const now = new Date();
      const currentHour = now.getHours();
      const lat = locationRef.current ? locationRef.current.latitude : 18.61863;
      const lng = locationRef.current ? locationRef.current.longitude : 73.74808;

      const riskRes = await fetch(
        `${buildApiBase(activeIp)}/predict-risk/?hour=${currentHour}&lat=${lat}&lng=${lng}`
      );
      if (riskRes.ok) {
        setGatewayOnline(true);
        const data = await riskRes.json();
        setAiRiskData({ ...data.prediction, params: data.parameters });
      }

      const zonesRes = await fetch(`${buildApiBase(activeIp)}/safety-zones/?lat=${lat}&lng=${lng}`);
      if (zonesRes.ok) {
        const zones = await zonesRes.json();
        setNearbyZones(zones);
      }
    } catch (e) {
      setGatewayOnline(false);
      console.warn('Radar fetch error:', e);
    } finally {
      setLoadingRadar(false);
    }
  };

  // --- Emergency SOS Beacon Dispatcher ---
  const triggerSOS = async (method = 'Manual SOS Button') => {
    if (sosStatusRef.current === 'SENDING') return;
    sosStatusRef.current = 'SENDING';
    setSosStatus('SENDING');
    Vibration.vibrate([0, 500, 200, 500, 200, 500]);

    // 1. Resolve User Name & Phone from live ref or storage (Never 'Citizen User')
    let currentName = userNameRef.current;
    let currentPhone = phoneNumberRef.current;
    let currentIp = serverIpRef.current || DEFAULT_SERVER_IP;

    if (!currentName || !currentPhone) {
      currentName = (await AsyncStorage.getItem('@user_name')) || '';
      currentPhone = (await AsyncStorage.getItem('@user_phone')) || '';
    }
    if (!currentName || !currentPhone) {
      setSosStatus('IDLE');
      sosStatusRef.current = 'IDLE';
      setShowEditModal(true);
      Alert.alert('Register First', 'Please create your citizen safety profile before sending an SOS alert.');
      return;
    }

    // 2. Resolve Exact Live Coordinates
    let currentLat = locationRef.current ? locationRef.current.latitude : 18.61863;
    let currentLng = locationRef.current ? locationRef.current.longitude : 73.74808;

    try {
      const fresh = await Promise.race([
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }),
        new Promise((_, reject) => setTimeout(() => reject('timeout'), 2500))
      ]);
      if (fresh && fresh.coords) {
        currentLat = fresh.coords.latitude;
        currentLng = fresh.coords.longitude;
        setLocation(fresh.coords);
        locationRef.current = fresh.coords;
      }
    } catch (e) {
      if (!locationRef.current) {
        const lastKnown = await Location.getLastKnownPositionAsync({});
        if (lastKnown && lastKnown.coords) {
          currentLat = lastKnown.coords.latitude;
          currentLng = lastKnown.coords.longitude;
          setLocation(lastKnown.coords);
          locationRef.current = lastKnown.coords;
        }
      }
    }

    const mapsUrl = `https://maps.google.com/?q=${currentLat.toFixed(5)},${currentLng.toFixed(5)}`;
    const currentAddress = addressTextRef.current || userCityRef.current || 'Live GPS Location';
    const sosMessage = `🚨 EMERGENCY SOS ALERT from ${currentName}!\nI am in danger and need urgent help.\n📍 Live Location: ${currentAddress}\n🗺️ Google Maps: ${mapsUrl}\nPolice 112 CAD has been dispatched.`;

    // 3. Transmit to Police CAD Gateway with automatic LAN fallback
    try {
      let response;
      try {
        response = await fetch(`${buildApiBase(currentIp)}/sos/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            user_name: currentName,
            phone_number: currentPhone,
            latitude: currentLat,
            longitude: currentLng,
            trigger_method: method,
            status: 'PENDING'
          }),
        });
      } catch (err) {
        if (currentIp !== DEFAULT_SERVER_IP) {
          // Self-heal and retry on default gateway
          response = await fetch(`${buildApiBase(DEFAULT_SERVER_IP)}/sos/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              user_name: currentName,
              phone_number: currentPhone,
              latitude: currentLat,
              longitude: currentLng,
              trigger_method: method,
              status: 'PENDING'
            }),
          });
          setServerIp(DEFAULT_SERVER_IP);
          serverIpRef.current = DEFAULT_SERVER_IP;
          await AsyncStorage.setItem('@server_ip', DEFAULT_SERVER_IP);
        } else {
          throw err;
        }
      }

      if (response && response.ok) {
        setGatewayOnline(true);
        const data = await response.json();
        setSosStatus('SENT');
        sosStatusRef.current = 'SENT';
        setLastAlertId(data.id);
        setLastAlertCreatedAt(data.created_at || new Date().toISOString());
        lastAlertIdRef.current = data.id;
        lastPoliceStatusRef.current = 'PENDING';
        setPoliceStatusBadge('📡 DISTRESS BEACON ACTIVE ON POLICE CAD DESK');

        const gd = data.guardian_dispatch || null;
        setLastGuardianDispatch(gd);
        setLastSosMessage(sosMessage);

        const guardianPhones = guardians.map(g => g.phone).join(',');
        const smsSep = Platform.OS === 'ios' ? '&' : '?';
        const serverSmsSent = gd && gd.sms_mode === 'twilio_sms' && gd.sms_sent > 0;
        const guardianStatusLine = serverSmsSent
          ? `✅ Server SMS sent automatically to ${gd.sms_sent}/${gd.total_guardians} guardian(s)!`
          : `📲 Tap below to send live GPS SMS/WhatsApp to your ${guardians.length} guardian(s) now.`;

        Alert.alert(
          '🚨 EMERGENCY SOS TRANSMITTED',
          `Your distress beacon has reached Police CAD HQ.\n\nCitizen: ${currentName} (${currentPhone})\nAssigned District: ${data.district_name || data.district_code || 'Auto-Routed'}\nDate & Time: ${formatDateTime(data.created_at || new Date().toISOString())}\nGPS: ${currentLat.toFixed(5)}, ${currentLng.toFixed(5)}\nLocality: ${currentAddress}\n\n${guardianStatusLine}`,
          [
            ...(guardians.length > 0
              ? [
                  {
                    text: `SMS ${guardians.length} Guardians`,
                    onPress: () => {
                      Linking.openURL(`sms:${guardianPhones}${smsSep}body=${encodeURIComponent(sosMessage)}`).catch(() => {});
                    },
                  },
                  {
                    text: 'WhatsApp',
                    onPress: () => {
                      Linking.openURL(`whatsapp://send?text=${encodeURIComponent(sosMessage)}`).catch(() => Alert.alert('WhatsApp Not Installed'));
                    },
                  },
                ]
              : []),
            { text: 'OK' },
          ]
        );
      } else {
        setSosStatus('ERROR');
        sosStatusRef.current = 'ERROR';
      }
    } catch (error) {
      setGatewayOnline(false);
      setSosStatus('ERROR');
      sosStatusRef.current = 'ERROR';
      Alert.alert(
        'Connection Error',
        `Could not connect to Police Gateway at ${formatGatewayLabel(currentIp)}.\nCheck IP or HTTPS URL in ⚙️ Settings.`
      );
    }
  };

  const handleCitizenSafeReset = async () => {
    if (serverStrobeLockedRef.current) {
      Alert.alert(
        '🔒 Strobe Alert Locked',
        `Only the handling officer${strobeOwnerLabel ? ` (${strobeOwnerLabel})` : ''} can turn off the active strobe alert and close this emergency beacon.`
      );
      return;
    }
    const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
    const alertId = lastAlertIdRef.current;
    if (alertId) {
      try {
        const res = await fetch(`${buildApiBase(activeIp)}/sos/${alertId}/citizen_safe/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone_number: phoneNumberRef.current }),
        });
        if (res.status === 403) {
          const err = await res.json().catch(() => ({}));
          Alert.alert('🔒 Locked by Officer', err.error || 'Only the handling officer can stop an active strobe alert.');
          return;
        }
      } catch (e) {}
    }
    setSosStatus('IDLE');
    sosStatusRef.current = 'IDLE';
    setLastAlertId(null);
    setLastAlertCreatedAt(null);
    setDispatchInfo(null);
    setLastGuardianDispatch(null);
    setLastSosMessage('');
    lastAlertIdRef.current = null;
    lastPoliceStatusRef.current = 'IDLE';
    setPoliceStatusBadge(null);
  };

  // --- Test Guardian Broadcast ---
  const testGuardianBroadcast = () => {
    if (guardians.length === 0) {
      Alert.alert('No Guardians', 'Please add at least 1 Emergency Guardian.');
      return;
    }
    const currentLat = locationRef.current ? locationRef.current.latitude : 18.61863;
    const currentLng = locationRef.current ? locationRef.current.longitude : 73.74808;
    const mapsUrl = `https://maps.google.com/?q=${currentLat.toFixed(5)},${currentLng.toFixed(5)}`;
    const testMsg = `⚠️ [TEST ALERT] Suraksha 24/7 Safety Check from ${userName || 'SafeZone Citizen'}.\nLive GPS: ${mapsUrl}\nLocality: ${addressText}.\nThis is a verification test.`;

    const phones = guardians.map(g => g.phone).join(',');
    const smsSep = Platform.OS === 'ios' ? '&' : '?';
    Alert.alert(
      'Guardian SOS Broadcast',
      `Dispatch test alert to all ${guardians.length} Guardians:\n` + guardians.map(g => `• ${g.name} (${g.relation})`).join('\n'),
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Send SMS',
          onPress: () => Linking.openURL(`sms:${phones}${smsSep}body=${encodeURIComponent(testMsg)}`).catch(() => {}),
        },
        {
          text: 'WhatsApp',
          onPress: () => Linking.openURL(`whatsapp://send?text=${encodeURIComponent(testMsg)}`).catch(() => Alert.alert('WhatsApp Not Installed')),
        },
      ]
    );
  };

  // --- Screen Strobe, Camera Torch, Siren & Haptic Alert (Officer-Only Turn Off When Synced!) ---
  const toggleSiren = async () => {
    if (serverStrobeLockedRef.current) {
      Alert.alert(
        '🔒 Officer-Only Turn Off',
        `This strobe alert is locked to this active SOS case.\n\nOnly the handling officer${strobeOwnerLabel ? ` (${strobeOwnerLabel})` : ''} can turn it off from the Police CAD Portal.`
      );
      return;
    }

    if (isSirenActive) {
      Vibration.cancel();
      setIsSirenActive(false);
      return;
    }

    // Request camera permission for real blinking flashlight torch
    if (!cameraPermission?.granted) {
      try { await requestCameraPermission(); } catch (e) {}
    }

    // If an SOS alert is active on CAD, sync strobe to backend so officer sees it & takes shutoff control!
    const alertId = lastAlertIdRef.current;
    const activeIp = serverIpRef.current || DEFAULT_SERVER_IP;
    if (alertId) {
      try {
        const res = await fetch(`${buildApiBase(activeIp)}/sos/${alertId}/activate_strobe/`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ phone_number: phoneNumberRef.current }),
        });
        if (res.ok) {
          setServerStrobeLocked(true);
          serverStrobeLockedRef.current = true;
        }
      } catch (e) {}
    }
    setIsSirenActive(true);
  };

  // --- Fake Escape Call Generator ---
  const triggerFakeCall = () => {
    setShowFakeCallModal(true);
    setIsFakeCallActive(false);
    setFakeCallTimer(0);
    Vibration.vibrate([0, 800, 600, 800, 600, 800], true);
  };

  const acceptFakeCall = () => {
    Vibration.cancel();
    setIsFakeCallActive(true);
  };

  const endFakeCall = () => {
    Vibration.cancel();
    setIsFakeCallActive(false);
    setShowFakeCallModal(false);
    setFakeCallTimer(0);
  };

  return (
    <View style={[styles.container, { paddingTop: Math.max(insets.top, 10) }]}>
      <StatusBar barStyle="light-content" backgroundColor="#070e19" />

      {/* Hidden 1x1 CameraView exclusively for real blinking flashlight LED torch during strobe alert */}
      {isSirenActive && cameraPermission?.granted && (
        <CameraView
          style={{ width: 1, height: 1, position: 'absolute', opacity: 0 }}
          facing="back"
          enableTorch={strobeFlashOn}
        />
      )}

      {/* Top Header */}
      <View style={styles.header}>
        <View>
          <View style={styles.titleRow}>
            <Text style={styles.appTitle}>SURAKSHA 24/7</Text>
            <Text style={styles.hindiTitle}>सुरक्षा AI</Text>
          </View>
          <Text style={styles.subTitle}>Women & Citizen Emergency Network</Text>
        </View>
        <View style={styles.userBadge}>
          <Text style={styles.badgeName}>{userName || 'Register Profile'}</Text>
          <Text style={styles.badgeStatus}>{isProfileSet ? '🟢 Shield Active' : '🟡 Setup Pending'}</Text>
        </View>
      </View>

      {/* Main Tab Content Body (Takes full remaining space) */}
      <View style={styles.tabBody}>
        {/* ==================== TAB 1: SOS SHIELD ==================== */}
        {activeTab === 'SOS' && (
          <ScrollView style={styles.scrollArea} contentContainerStyle={styles.tabContent} showsVerticalScrollIndicator={false}>
            {/* Visual Emergency Strobe, Torch, Siren & Vibration Banner */}
            {isSirenActive && (
              <TouchableOpacity
                style={[styles.strobeAlertBanner, strobeFlashOn ? styles.strobeBlue : styles.strobeRed]}
                onPress={toggleSiren}
              >
                <Text style={styles.strobeAlertText}>
                  {serverStrobeLocked
                    ? `🚨 STROBE, SIREN & FLASH ACTIVE • 🔒 ONLY HANDLING OFFICER${strobeOwnerLabel ? ` (${strobeOwnerLabel})` : ''} CAN TURN OFF`
                    : '🚨 VISUAL STROBE, SIREN & FLASH ACTIVE • TAP TO STOP'}
                </Text>
              </TouchableOpacity>
            )}

            {/* Dispatched Ground Officer Card (ETA + Direct Call Button!) */}
            {dispatchInfo && (
              <View style={styles.dispatchUnitCard}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.dispatchUnitTitle}>🚓 Ground Officer Dispatched</Text>
                  {dispatchInfo.eta && (
                    <Text style={styles.dispatchEtaPill}>ETA: {dispatchInfo.eta} MIN</Text>
                  )}
                </View>
                <Text style={styles.dispatchOfficerName}>Officer: {dispatchInfo.officerName}</Text>
                {dispatchInfo.officerPhone ? (
                  <Text style={styles.dispatchOfficerPhone}>📞 {dispatchInfo.officerPhone}</Text>
                ) : null}
                {dispatchInfo.dispatchedAt ? (
                  <Text style={styles.firTimeText}>Dispatched: {formatDateTime(dispatchInfo.dispatchedAt)}</Text>
                ) : null}
                {dispatchInfo.officerPhone ? (
                  <TouchableOpacity
                    style={styles.btnCallGroundOfficer}
                    onPress={() => Linking.openURL(`tel:${dispatchInfo.officerPhone.replace(/[^+\d]/g, '')}`).catch(() => {})}
                  >
                    <Text style={styles.btnCallGroundOfficerText}>📞 Call Ground Officer Now</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            )}

            {/* Live Police Dispatch Status Banner */}
            {policeStatusBadge && (
              <View style={styles.policeStatusBanner}>
                <Text style={styles.policeStatusBannerText}>{policeStatusBadge}</Text>
              </View>
            )}

            {/* Live GPS Fix Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardHeaderTitle}>📍 Live Satellite Positioning</Text>
                {isLocating ? <ActivityIndicator size="small" color="#00d2ff" /> : <Text style={styles.liveTag}>LIVE GPS</Text>}
              </View>
              <Text style={styles.addressText}>{addressText}</Text>
              {location && (
                <Text style={styles.coordText}>
                  Lat: {location.latitude.toFixed(5)}  |  Lng: {location.longitude.toFixed(5)}
                </Text>
              )}
            </View>

            {/* Smart Shake Status */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardHeaderTitle}>⚡ Anti-False-Alarm Shake Detection</Text>
                <Text style={styles.activeTag}>ARMED</Text>
              </View>
              <Text style={styles.cardDesc}>
                Requires 3 deliberate violent jerks in 1.5s. Walking or pocket handling will not trigger false alarms.
              </Text>
            </View>

            {/* Warning if existing account has fewer than 2 guardians */}
            {isProfileSet && guardians.length < 2 && (
              <TouchableOpacity
                style={styles.guardianWarnBanner}
                onPress={() => setActiveTab('GUARDIANS')}
              >
                <Text style={styles.guardianWarnText}>
                  ⚠️ Only {guardians.length}/2 mandatory guardian(s) added. Tap here to add at least 2 so SOS alerts reach family!
                </Text>
              </TouchableOpacity>
            )}

            {/* Guardian Live GPS Dispatch Strip while SOS is active */}
            {sosStatus === 'SENT' && guardians.length > 0 && (
              <View style={styles.guardianDispatchCard}>
                <Text style={styles.guardianDispatchTitle}>
                  {lastGuardianDispatch?.sms_mode === 'twilio_sms' && lastGuardianDispatch?.sms_sent > 0
                    ? `✅ Auto-SMS Sent to ${lastGuardianDispatch.sms_sent}/${lastGuardianDispatch.total_guardians} Guardians`
                    : `📲 Alert Your ${guardians.length} Guardians with Live GPS`}
                </Text>
                <View style={styles.guardianDispatchBtnRow}>
                  <TouchableOpacity
                    style={styles.btnSendGuardianSms}
                    onPress={() => {
                      const phones = guardians.map(g => g.phone).join(',');
                      const smsSep = Platform.OS === 'ios' ? '&' : '?';
                      const lat = locationRef.current ? locationRef.current.latitude : 18.61863;
                      const lng = locationRef.current ? locationRef.current.longitude : 73.74808;
                      const msg = lastSosMessage || `🚨 EMERGENCY SOS ALERT from ${userName}!\n📍 Live Location: ${addressText}\n🗺️ https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
                      Linking.openURL(`sms:${phones}${smsSep}body=${encodeURIComponent(msg)}`).catch(() => {});
                    }}
                  >
                    <Text style={styles.btnSendGuardianSmsText}>💬 SMS All ({guardians.length})</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.btnSendGuardianWa}
                    onPress={() => {
                      const lat = locationRef.current ? locationRef.current.latitude : 18.61863;
                      const lng = locationRef.current ? locationRef.current.longitude : 73.74808;
                      const msg = lastSosMessage || `🚨 EMERGENCY SOS ALERT from ${userName}!\n📍 Live Location: ${addressText}\n🗺️ https://maps.google.com/?q=${lat.toFixed(5)},${lng.toFixed(5)}`;
                      Linking.openURL(`whatsapp://send?text=${encodeURIComponent(msg)}`).catch(() => Alert.alert('WhatsApp Not Installed'));
                    }}
                  >
                    <Text style={styles.btnSendGuardianSmsText}>🟢 WhatsApp</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}

            {/* Giant SOS Panic Button */}
            <View style={styles.sosContainer}>
              <TouchableOpacity 
                style={[
                  styles.giantSosButton, 
                  sosStatus === 'SENT' && styles.giantSosButtonActive,
                  isSirenActive && styles.giantSosButtonSiren
                ]}
                activeOpacity={0.85}
                onPress={() => triggerSOS('Manual SOS Button')}
              >
                <Text style={styles.sosEmoji}>🚨</Text>
                <Text style={styles.sosTitle}>EMERGENCY</Text>
                <Text style={styles.sosSub}>
                  {sosStatus === 'SENDING' ? 'TRANSMITTING...' : sosStatus === 'SENT' ? 'BEACON ACTIVE' : 'SOS SIGNAL'}
                </Text>
              </TouchableOpacity>

              {/* Reset / I Am Safe Button */}
              {sosStatus === 'SENT' && (
                <TouchableOpacity
                  style={styles.btnResetSos}
                  onPress={handleCitizenSafeReset}
                >
                  <Text style={styles.btnResetSosText}>🟢 I Am Safe • Clear Distress Beacon</Text>
                </TouchableOpacity>
              )}
            </View>

            {/* Tactical Quick Action Toolset */}
            <View style={styles.toolsRow}>
              <TouchableOpacity
                style={[styles.toolBtn, isSirenActive && styles.toolBtnActive]}
                onPress={toggleSiren}
              >
                <Text style={styles.toolIcon}>{serverStrobeLocked ? '🔒' : '🚨'}</Text>
                <Text style={styles.toolLabel}>
                  {serverStrobeLocked ? 'Officer Lock' : (isSirenActive ? 'Stop Strobe' : 'Strobe Alert')}
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.toolBtn}
                onPress={triggerFakeCall}
              >
                <Text style={styles.toolIcon}>📞</Text>
                <Text style={styles.toolLabel}>Fake Escape Call</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={styles.toolBtn}
                onPress={() => Linking.openURL('tel:112')}
              >
                <Text style={styles.toolIcon}>🛡️</Text>
                <Text style={styles.toolLabel}>Call 112</Text>
              </TouchableOpacity>
            </View>

            {/* Official Police FIR Records Card (Sent from Police CAD) */}
            {firRecords.length > 0 && (
              <View style={styles.firCard}>
                <View style={styles.cardHeaderRow}>
                  <Text style={styles.firCardHeaderTitle}>📄 Official Police FIR Records</Text>
                  <Text style={styles.firCountTag}>{firRecords.length} FILED</Text>
                </View>
                {firRecords.slice(0, 3).map(fir => (
                  <TouchableOpacity
                    key={fir.id}
                    style={styles.firListItem}
                    activeOpacity={0.8}
                    onPress={() => setSelectedFir(fir)}
                  >
                    <View style={styles.firListRow}>
                      <Text style={styles.firNumberText}>{fir.fir_number || `DOSSIER #${fir.id}`}</Text>
                      <Text style={styles.firViewTag}>VIEW ➔</Text>
                    </View>
                    <Text style={styles.firMetaText}>
                      {fir.district_name || fir.district_code} • {fir.status.replace('_', ' ')}
                    </Text>
                    <Text style={styles.firTimeText}>
                      SOS: {formatDateTime(fir.created_at)}
                    </Text>
                    <Text style={styles.firTimeText}>
                      Sent: {formatDateTime(fir.fir_sent_at)}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {/* Connected Gateway Info */}
            <View style={styles.networkFooter}>
              <Text style={styles.networkStatusText}>
                {sosStatus === 'SENT'
                  ? `🚨 Distress Beacon #${lastAlertId || ''} Active on Police CAD${lastAlertCreatedAt ? `\n📅 ${formatDateTime(lastAlertCreatedAt)}` : ''}`
                  : gatewayOnline === true
                    ? '✅ Connected to Maharashtra Police CAD Gateway'
                    : gatewayOnline === false
                      ? '🔴 CAD Gateway Offline • Check Wi-Fi & IP in ⚙️ Settings'
                      : '🔄 Checking Maharashtra Police CAD Gateway...'}
              </Text>
              <Text style={styles.networkIpText}>Gateway: {formatGatewayLabel(serverIp)}</Text>
            </View>
          </ScrollView>
        )}

        {/* ==================== TAB 2: 5 GUARDIANS (EMERGENCY CONTACTS) ==================== */}
        {activeTab === 'GUARDIANS' && (
          <ScrollView style={styles.scrollArea} contentContainerStyle={styles.tabContent} showsVerticalScrollIndicator={false}>
            <View style={styles.sectionHeaderRow}>
              <View>
                <Text style={styles.sectionTitle}>5 Emergency Guardians</Text>
                <Text style={styles.sectionSub}>Auto-notified with your live GPS location during SOS</Text>
              </View>
              {guardians.length < 5 && (
                <TouchableOpacity 
                  style={styles.btnAddGuardian}
                  onPress={() => setShowAddGuardianModal(true)}
                >
                  <Text style={styles.btnAddGuardianText}>➕ Add</Text>
                </TouchableOpacity>
              )}
            </View>

            {guardians.length === 0 ? (
              <View style={styles.emptyGuardianCard}>
                <Text style={styles.emptyGuardianTitle}>No Emergency Guardians Yet</Text>
                <Text style={styles.emptyGuardianText}>
                  Tap &ldquo;➕ Add&rdquo; above to save up to 5 trusted family members or friends who will receive your live GPS link during an SOS.
                </Text>
              </View>
            ) : (
              guardians.map((g, idx) => (
                <View key={g.id || idx} style={styles.guardianCard}>
                  <View style={styles.guardianAvatar}>
                    <Text style={styles.guardianAvatarText}>{g.name.charAt(0).toUpperCase()}</Text>
                  </View>
                  <View style={styles.guardianInfo}>
                    <Text style={styles.guardianName}>{g.name}</Text>
                    <Text style={styles.guardianPhone}>{g.phone}</Text>
                    <Text style={styles.guardianRelation}>Relationship: {g.relation}</Text>
                  </View>
                  <TouchableOpacity 
                    style={styles.btnRemoveGuardian}
                    onPress={() => removeGuardian(g.id)}
                  >
                    <Text style={styles.btnRemoveText}>✕</Text>
                  </TouchableOpacity>
                </View>
              ))
            )}

            {/* One-Tap Test Broadcast to all 5 Guardians */}
            <TouchableOpacity 
              style={styles.btnTestBroadcast}
              onPress={testGuardianBroadcast}
            >
              <Text style={styles.btnTestBroadcastText}>⚡ Broadcast Test SOS to All Guardians</Text>
            </TouchableOpacity>
          </ScrollView>
        )}

        {/* ==================== TAB 3: SAFETY RADAR (AI RISK) ==================== */}
        {activeTab === 'RADAR' && (
          <ScrollView style={styles.scrollArea} contentContainerStyle={styles.tabContent} showsVerticalScrollIndicator={false}>
            {/* Dynamic AI Safety Score Card */}
            <View style={styles.card}>
              <View style={styles.cardHeaderRow}>
                <Text style={styles.cardHeaderTitle}>🤖 AI Neighborhood Risk Score</Text>
                {loadingRadar && <ActivityIndicator size="small" color="#00d2ff" />}
              </View>

              {aiRiskData ? (
                <View style={styles.radarScoreBox}>
                  <View style={[styles.radarScoreCircle, aiRiskData.safety_level === 'SAFE' ? styles.safeBorder : aiRiskData.safety_level === 'MODERATE' ? styles.moderateBorder : styles.unsafeBorder]}>
                    <Text style={styles.radarScoreValue}>{aiRiskData.safety_score_pct}%</Text>
                    <Text style={styles.radarScoreLabel}>SAFETY</Text>
                  </View>
                  <View style={styles.radarScoreDetails}>
                    <Text style={[styles.riskLevelTag, aiRiskData.safety_level === 'SAFE' ? styles.safeText : aiRiskData.safety_level === 'MODERATE' ? styles.moderateText : styles.unsafeText]}>
                      {aiRiskData.safety_level} RISK ZONE
                    </Text>
                    <Text style={styles.radarSubText}>
                      {aiRiskData.params?.nearest_zone
                        ? `Near ${aiRiskData.params.nearest_zone} • Nearby incidents: ${aiRiskData.params.incident_count} • Light ${aiRiskData.params.lighting_score}/10`
                        : 'Based on GPS location, hour, lighting, and nearby incident density.'}
                    </Text>
                    <Text style={styles.modelTag}>{aiRiskData.model_used}</Text>
                  </View>
                </View>
              ) : (
                <Text style={styles.cardDesc}>Connecting to Machine Learning Risk Engine...</Text>
              )}
            </View>

            {/* List of Verified Safe Havens & Caution Zones */}
            <Text style={styles.radarSectionTitle}>Nearby Verified Safety Zones & Caution Spots</Text>
            {nearbyZones.map((z) => (
              <View key={z.id} style={styles.zoneCard}>
                <View style={styles.zoneTop}>
                  <Text style={styles.zoneName}>{z.area_name}</Text>
                  <View style={[styles.zoneBadge, z.safety_level === 'SAFE' ? styles.safeBg : z.safety_level === 'MODERATE' ? styles.moderateBg : styles.unsafeBg]}>
                    <Text style={styles.zoneBadgeText}>{z.safety_level}</Text>
                  </View>
                </View>
                {z.distance_km != null && (
                  <Text style={styles.zoneDistanceText}>📍 {z.distance_km} km away from your location</Text>
                )}
                <Text style={styles.zoneDesc}>{z.description || 'Verified area in police records.'}</Text>
                <Text style={styles.zoneIncidents}>Past Reports: {z.incident_count}</Text>
              </View>
            ))}
          </ScrollView>
        )}

        {/* ==================== TAB 4: SETTINGS & GATEWAY ==================== */}
        {activeTab === 'SETTINGS' && (
          <ScrollView style={styles.scrollArea} contentContainerStyle={styles.tabContent} showsVerticalScrollIndicator={false}>
            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>Citizen Profile</Text>
              <Text style={styles.profileField}>Name: <Text style={styles.boldText}>{userName || 'Not Registered'}</Text></Text>
              <Text style={styles.profileField}>Phone: <Text style={styles.boldText}>{phoneNumber || 'Not Registered'}</Text></Text>
              <Text style={styles.profileField}>City / Area: <Text style={styles.boldText}>{userCity || 'Auto-detected via GPS'}</Text></Text>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>Police 112 CAD Gateway Network</Text>
              <Text style={styles.cardDesc}>
                Enter your local Wi-Fi IP for LAN testing, or a full https:// URL when connected to the deployed cloud server.
              </Text>
              <Text style={styles.profileField}>Current Gateway: <Text style={styles.boldText}>{formatGatewayLabel(serverIp)}</Text></Text>
              <Text style={styles.profileField}>Push Notifications: <Text style={styles.boldText}>{pushStatus}</Text></Text>
            </View>

            <TouchableOpacity 
              style={styles.btnActionSecondary}
              onPress={() => setShowEditModal(true)}
            >
              <Text style={styles.btnActionText}>⚙️ Edit Profile & Change Server IP</Text>
            </TouchableOpacity>

            <TouchableOpacity 
              style={styles.btnLogoutAction}
              onPress={handleLogout}
            >
              <Text style={styles.btnLogoutText}>🚪 Switch Citizen Account</Text>
            </TouchableOpacity>
          </ScrollView>
        )}
      </View>

      {/* =========================================================================
          BOTTOM NAVIGATION BAR (SOLID DOCK ELEVATED ABOVE ANDROID SOFT KEYS)
          ========================================================================= */}
      <View style={[styles.bottomNav, { paddingBottom: Math.max(insets.bottom, 16) }]}>
        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'SOS' && styles.navItemActive]}
          onPress={() => setActiveTab('SOS')}
          activeOpacity={0.7}
        >
          <Text style={styles.navIcon}>🚨</Text>
          <Text style={[styles.navText, activeTab === 'SOS' && styles.navTextActive]}>SOS Shield</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'GUARDIANS' && styles.navItemActive]}
          onPress={() => setActiveTab('GUARDIANS')}
          activeOpacity={0.7}
        >
          <Text style={styles.navIcon}>👥</Text>
          <Text style={[styles.navText, activeTab === 'GUARDIANS' && styles.navTextActive]}>Guardians ({guardians.length})</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'RADAR' && styles.navItemActive]}
          onPress={() => setActiveTab('RADAR')}
          activeOpacity={0.7}
        >
          <Text style={styles.navIcon}>🗺️</Text>
          <Text style={[styles.navText, activeTab === 'RADAR' && styles.navTextActive]}>Safety Radar</Text>
        </TouchableOpacity>

        <TouchableOpacity 
          style={[styles.navItem, activeTab === 'SETTINGS' && styles.navItemActive]}
          onPress={() => setActiveTab('SETTINGS')}
          activeOpacity={0.7}
        >
          <Text style={styles.navIcon}>⚙️</Text>
          <Text style={[styles.navText, activeTab === 'SETTINGS' && styles.navTextActive]}>Settings</Text>
        </TouchableOpacity>
      </View>

      {/* ==================== MODAL: ADD GUARDIAN ==================== */}
      <Modal visible={showAddGuardianModal} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalBox}>
            <Text style={styles.modalHeaderTitle}>Add Emergency Guardian</Text>
            <Text style={styles.modalHeaderSub}>This contact will receive automated SMS & WhatsApp with live GPS coordinates.</Text>

            <Text style={styles.inputLabel}>Guardian Full Name</Text>
            <TextInput 
              style={styles.modalInput}
              placeholder="e.g. Papa / Priya Sharma"
              placeholderTextColor="#64748b"
              value={guardianName}
              onChangeText={setGuardianName}
            />

            <Text style={styles.inputLabel}>Guardian Mobile Number</Text>
            <TextInput 
              style={styles.modalInput}
              placeholder="+91 98765 43210"
              placeholderTextColor="#64748b"
              keyboardType="phone-pad"
              value={guardianPhone}
              onChangeText={setGuardianPhone}
            />

            <Text style={styles.inputLabel}>Relationship</Text>
            <TextInput 
              style={styles.modalInput}
              placeholder="e.g. Mother / Father / Roommate"
              placeholderTextColor="#64748b"
              value={guardianRelation}
              onChangeText={setGuardianRelation}
            />

            <View style={styles.modalButtonRow}>
              <TouchableOpacity 
                style={styles.btnModalCancel}
                onPress={() => setShowAddGuardianModal(false)}
              >
                <Text style={styles.btnModalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity 
                style={styles.btnModalSave}
                onPress={addGuardian}
              >
                <Text style={styles.btnModalSaveText}>Add Guardian</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ==================== MODAL: FIRST-TIME REGISTRATION & PROFILE SETTINGS ==================== */}
      <Modal visible={profileChecked && showEditModal} animationType="fade" transparent={true}>
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalScroll} keyboardShouldPersistTaps="handled">
            <View style={styles.modalBox}>
              <Text style={styles.modalHeaderTitle}>
                {isProfileSet ? 'Edit Citizen Profile' : '🛡️ Create Your SafeZone Account'}
              </Text>
              <Text style={styles.modalHeaderSub}>
                {isProfileSet
                  ? 'Update your emergency profile or Police CAD server gateway.'
                  : 'Register your own details so SOS alerts, live GPS, and Police FIR copies go straight to you.'}
              </Text>

              <Text style={styles.inputLabel}>Your Full Name *</Text>
              <TextInput 
                style={styles.modalInput}
                placeholder="e.g. Rohan Patil"
                placeholderTextColor="#64748b"
                value={userName}
                onChangeText={setUserName}
              />

              <Text style={styles.inputLabel}>Mobile Number *</Text>
              <TextInput 
                style={styles.modalInput}
                placeholder="e.g. +91 98765 43210"
                placeholderTextColor="#64748b"
                keyboardType="phone-pad"
                value={phoneNumber}
                onChangeText={setPhoneNumber}
              />

              <Text style={styles.inputLabel}>City / Area (Optional)</Text>
              <TextInput 
                style={styles.modalInput}
                placeholder="e.g. Karjat / Nashik / Pune"
                placeholderTextColor="#64748b"
                value={userCity}
                onChangeText={setUserCity}
              />

              {!isProfileSet && (
                <>
                  <View style={styles.onboardingDivider} />
                  <Text style={styles.onboardingSectionTitle}>Emergency Guardians (Minimum 2 Required *)</Text>
                  <Text style={styles.ipHintText}>
                    When you press SOS or shake your phone, your exact live GPS link and alert go to these guardians and Police 112 CAD.
                  </Text>

                  <Text style={styles.guardianSlotHeader}>Guardian 1 (Required *)</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Full name (e.g. Mom / Dad)"
                    placeholderTextColor="#64748b"
                    value={setupG1Name}
                    onChangeText={setSetupG1Name}
                  />
                  <TextInput
                    style={[styles.modalInput, { marginTop: 6 }]}
                    placeholder="10-digit mobile number (e.g. +91 98220 11111)"
                    placeholderTextColor="#64748b"
                    keyboardType="phone-pad"
                    value={setupG1Phone}
                    onChangeText={setSetupG1Phone}
                  />
                  <TextInput
                    style={[styles.modalInput, { marginTop: 6 }]}
                    placeholder="Relationship (e.g. Mother / Father)"
                    placeholderTextColor="#64748b"
                    value={setupG1Relation}
                    onChangeText={setSetupG1Relation}
                  />

                  <Text style={styles.guardianSlotHeader}>Guardian 2 (Required *)</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Full name (e.g. Brother / Sister / Friend)"
                    placeholderTextColor="#64748b"
                    value={setupG2Name}
                    onChangeText={setSetupG2Name}
                  />
                  <TextInput
                    style={[styles.modalInput, { marginTop: 6 }]}
                    placeholder="10-digit mobile number (e.g. +91 98220 22222)"
                    placeholderTextColor="#64748b"
                    keyboardType="phone-pad"
                    value={setupG2Phone}
                    onChangeText={setSetupG2Phone}
                  />
                  <TextInput
                    style={[styles.modalInput, { marginTop: 6 }]}
                    placeholder="Relationship (e.g. Sibling / Spouse / Friend)"
                    placeholderTextColor="#64748b"
                    value={setupG2Relation}
                    onChangeText={setSetupG2Relation}
                  />

                  <Text style={styles.guardianSlotHeader}>Guardian 3 (Optional — Recommended)</Text>
                  <TextInput
                    style={styles.modalInput}
                    placeholder="Full name (optional)"
                    placeholderTextColor="#64748b"
                    value={setupG3Name}
                    onChangeText={setSetupG3Name}
                  />
                  <TextInput
                    style={[styles.modalInput, { marginTop: 6 }]}
                    placeholder="10-digit mobile number (optional)"
                    placeholderTextColor="#64748b"
                    keyboardType="phone-pad"
                    value={setupG3Phone}
                    onChangeText={setSetupG3Phone}
                  />
                  <TextInput
                    style={[styles.modalInput, { marginTop: 6 }]}
                    placeholder="Relationship (e.g. Friend / Relative)"
                    placeholderTextColor="#64748b"
                    value={setupG3Relation}
                    onChangeText={setSetupG3Relation}
                  />
                </>
              )}

              <TouchableOpacity
                style={styles.advancedToggleBtn}
                onPress={() => setShowServerAdvanced(prev => !prev)}
              >
                <Text style={styles.advancedToggleText}>
                  {showServerAdvanced ? '▼ Hide Advanced Server Setting' : '▶ Advanced: Server Gateway'} ({formatGatewayLabel(serverIp).replace(/^https?:\/\//, '')})
                </Text>
              </TouchableOpacity>

              {showServerAdvanced && (
                <>
                  <Text style={styles.inputLabel}>Police Server IP or Cloud HTTPS URL</Text>
                  <TextInput 
                    style={styles.modalInput}
                    placeholder="e.g. https://safezone-112-cad.onrender.com or 10.11.202.85"
                    placeholderTextColor="#64748b"
                    autoCapitalize="none"
                    autoCorrect={false}
                    value={serverIp}
                    onChangeText={setServerIp}
                  />
                  <Text style={styles.ipHintText}>Default Gateway: {DEFAULT_SERVER_IP}</Text>
                </>
              )}

              <View style={styles.modalButtonRow}>
                {isProfileSet && (
                  <TouchableOpacity 
                    style={styles.btnModalCancel}
                    onPress={() => setShowEditModal(false)}
                  >
                    <Text style={styles.btnModalCancelText}>Cancel</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity 
                  style={styles.btnModalSave}
                  onPress={() => saveSettings(userName, phoneNumber, serverIp, userCity)}
                >
                  <Text style={styles.btnModalSaveText}>
                    {isProfileSet ? 'Save Profile' : 'Create Account & Activate Shield'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>
        </View>
      </Modal>

      {/* ==================== MODAL: OFFICIAL POLICE FIR COPY ==================== */}
      <Modal visible={Boolean(selectedFir)} animationType="slide" transparent={true}>
        <View style={styles.modalOverlay}>
          <ScrollView contentContainerStyle={styles.modalScroll}>
            {selectedFir && (
              <View style={styles.modalBox}>
                <Text style={styles.modalHeaderTitle}>📄 Official Police FIR Copy</Text>
                <Text style={styles.modalHeaderSub}>Maharashtra State Police • 112 CAD Digital Record</Text>

                <View style={styles.firDetailBlock}>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>FIR Number: </Text>{selectedFir.fir_number || `DOSSIER #${selectedFir.id}`}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>Case Status: </Text>{selectedFir.status.replace('_', ' ')}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>SOS Date &amp; Time: </Text>{formatDateTime(selectedFir.created_at)}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>FIR Sent On: </Text>{formatDateTime(selectedFir.fir_sent_at)}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>Jurisdiction: </Text>{selectedFir.district_name || selectedFir.district_code}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>Police Station: </Text>{selectedFir.fir_station || selectedFir.officer_station || 'Control Room'}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>Filing Officer: </Text>{selectedFir.fir_officer_name || selectedFir.officer_name || 'Duty Officer'} ({selectedFir.fir_officer_badge || selectedFir.officer_badge || 'CAD'})</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>Citizen: </Text>{selectedFir.user_name} ({selectedFir.phone_number})</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>GPS Coordinates: </Text>{Number(selectedFir.latitude).toFixed(5)}, {Number(selectedFir.longitude).toFixed(5)}</Text>
                  <Text style={styles.firDetailLine}><Text style={styles.firDetailLabel}>Trigger Method: </Text>{selectedFir.trigger_method}</Text>
                </View>

                <View style={styles.firRemarksBox}>
                  <Text style={styles.firRemarksTitle}>Officer Remarks / Instructions:</Text>
                  <Text style={styles.firRemarksBody}>
                    {selectedFir.fir_remarks || 'Official FIR / CAD incident report registered and forwarded to your mobile app.'}
                  </Text>
                </View>

                <TouchableOpacity
                  style={styles.btnModalSave}
                  onPress={() => setSelectedFir(null)}
                >
                  <Text style={styles.btnModalSaveText}>Close FIR Copy</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        </View>
      </Modal>

      {/* ==================== MODAL: FAKE ESCAPE CALL ==================== */}
      <Modal visible={showFakeCallModal} animationType="slide" transparent={false}>
        <View style={styles.fakeCallScreen}>
          {!isFakeCallActive ? (
            <View style={styles.fakeCallIncoming}>
              <View style={styles.fakeCallAvatar}>
                <Text style={styles.fakeCallAvatarText}>{(guardians[0]?.name || 'D').charAt(0).toUpperCase()}</Text>
              </View>
              <Text style={styles.fakeCallerName}>{guardians[0]?.name || 'Dad (Home)'}</Text>
              <Text style={styles.fakeCallerNumber}>{guardians[0]?.phone || '+91 98220 11111'}</Text>
              <Text style={styles.fakeCallStatus}>Incoming Call...</Text>

              <View style={styles.fakeCallActionRow}>
                <TouchableOpacity style={styles.btnDeclineCall} onPress={endFakeCall}>
                  <Text style={styles.fakeCallActionIcon}>📞</Text>
                  <Text style={styles.fakeCallActionText}>Decline</Text>
                </TouchableOpacity>
                <TouchableOpacity style={styles.btnAcceptCall} onPress={acceptFakeCall}>
                  <Text style={styles.fakeCallActionIcon}>📞</Text>
                  <Text style={styles.fakeCallActionText}>Accept</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.fakeCallActive}>
              <View style={styles.fakeCallAvatar}>
                <Text style={styles.fakeCallAvatarText}>{(guardians[0]?.name || 'D').charAt(0).toUpperCase()}</Text>
              </View>
              <Text style={styles.fakeCallerName}>{guardians[0]?.name || 'Dad (Home)'}</Text>
              <Text style={styles.fakeCallTimer}>
                {String(Math.floor(fakeCallTimer / 60)).padStart(2, '0')}:{String(fakeCallTimer % 60).padStart(2, '0')}
              </Text>
              <Text style={styles.fakeCallNotice}>Speak into phone naturally to safely exit the situation.</Text>

              <TouchableOpacity style={styles.btnEndCall} onPress={endFakeCall}>
                <Text style={styles.fakeCallActionIcon}>📞</Text>
                <Text style={styles.fakeCallActionText}>End Call</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#070e19',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 12,
    paddingBottom: 10,
    backgroundColor: '#0c1626',
    borderBottomWidth: 1.5,
    borderBottomColor: '#1a2b42',
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 6,
  },
  appTitle: {
    color: '#00d2ff',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 1.2,
  },
  hindiTitle: {
    color: '#f59e0b',
    fontSize: 13,
    fontWeight: '800',
  },
  subTitle: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '600',
    marginTop: 1,
  },
  userBadge: {
    alignItems: 'flex-end',
  },
  badgeName: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  badgeStatus: {
    color: '#10b981',
    fontSize: 10,
    fontWeight: '700',
    marginTop: 1,
  },
  tabBody: {
    flex: 1,
  },
  scrollArea: {
    flex: 1,
  },
  tabContent: {
    padding: 16,
    paddingBottom: 24,
  },
  policeStatusBanner: {
    backgroundColor: 'rgba(239, 68, 68, 0.2)',
    borderWidth: 1.5,
    borderColor: '#ef4444',
    borderRadius: 10,
    paddingVertical: 9,
    paddingHorizontal: 12,
    marginBottom: 10,
    alignItems: 'center',
  },
  policeStatusBannerText: {
    color: '#fca5a5',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  strobeAlertBanner: {
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 14,
    marginBottom: 10,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  strobeRed: { backgroundColor: '#dc2626' },
  strobeBlue: { backgroundColor: '#2563eb' },
  strobeAlertText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  card: {
    backgroundColor: '#0d1829',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#1e3350',
    marginBottom: 12,
  },
  cardHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  cardHeaderTitle: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  liveTag: {
    color: '#10b981',
    fontSize: 10,
    fontWeight: '800',
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  activeTag: {
    color: '#00d2ff',
    fontSize: 10,
    fontWeight: '800',
    backgroundColor: 'rgba(0, 210, 255, 0.15)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  addressText: {
    color: '#38bdf8',
    fontSize: 13,
    fontWeight: '600',
    marginTop: 2,
  },
  coordText: {
    color: '#94a3b8',
    fontSize: 11,
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier',
    marginTop: 4,
  },
  cardDesc: {
    color: '#94a3b8',
    fontSize: 12,
    lineHeight: 16,
    marginTop: 2,
  },
  sosContainer: {
    alignItems: 'center',
    marginVertical: 14,
  },
  giantSosButton: {
    width: 196,
    height: 196,
    borderRadius: 98,
    backgroundColor: '#dc2626',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#ef4444',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.85,
    shadowRadius: 26,
    elevation: 25,
    borderWidth: 6,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  giantSosButtonActive: {
    backgroundColor: '#991b1b',
    borderColor: '#ef4444',
  },
  giantSosButtonSiren: {
    backgroundColor: '#f59e0b',
    borderColor: '#ffffff',
  },
  sosEmoji: {
    fontSize: 40,
    marginBottom: 2,
  },
  sosTitle: {
    color: '#ffffff',
    fontSize: 22,
    fontWeight: '900',
    letterSpacing: 1.5,
  },
  sosSub: {
    color: 'rgba(255, 255, 255, 0.85)',
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1.8,
    marginTop: 2,
  },
  btnResetSos: {
    marginTop: 14,
    backgroundColor: '#10b981',
    paddingVertical: 10,
    paddingHorizontal: 18,
    borderRadius: 20,
    shadowColor: '#10b981',
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 6,
  },
  btnResetSosText: {
    color: '#042215',
    fontWeight: '800',
    fontSize: 12,
  },
  toolsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
    marginVertical: 10,
  },
  toolBtn: {
    flex: 1,
    backgroundColor: '#112238',
    paddingVertical: 12,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#1d3b60',
  },
  toolBtnActive: {
    backgroundColor: '#f59e0b',
    borderColor: '#ffffff',
  },
  toolIcon: {
    fontSize: 20,
    marginBottom: 4,
  },
  toolLabel: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '700',
  },
  networkFooter: {
    alignItems: 'center',
    marginTop: 10,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#152438',
  },
  networkStatusText: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
  },
  networkIpText: {
    color: '#64748b',
    fontSize: 10,
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier',
    marginTop: 2,
  },
  boldText: {
    fontWeight: '700',
    color: '#ffffff',
  },
  // --- Guardians Tab Styles ---
  sectionHeaderRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '800',
  },
  sectionSub: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 1,
  },
  btnAddGuardian: {
    backgroundColor: '#2563eb',
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  btnAddGuardianText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  guardianCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0d1829',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1a2e47',
    marginBottom: 8,
  },
  guardianAvatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: 'rgba(0, 210, 255, 0.15)',
    borderWidth: 1,
    borderColor: '#00d2ff',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  guardianAvatarText: {
    color: '#00d2ff',
    fontSize: 18,
    fontWeight: '800',
  },
  guardianInfo: {
    flex: 1,
  },
  guardianName: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  guardianPhone: {
    color: '#38bdf8',
    fontSize: 12,
    marginTop: 1,
  },
  guardianRelation: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 2,
  },
  btnRemoveGuardian: {
    padding: 8,
  },
  btnRemoveText: {
    color: '#ef4444',
    fontSize: 16,
    fontWeight: '800',
  },
  btnTestBroadcast: {
    backgroundColor: '#2563eb',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 12,
  },
  btnTestBroadcastText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '800',
  },
  // --- Radar Tab Styles ---
  radarScoreBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    marginTop: 8,
  },
  radarScoreCircle: {
    width: 74,
    height: 74,
    borderRadius: 37,
    borderWidth: 4,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#08101c',
  },
  safeBorder: { borderColor: '#10b981' },
  moderateBorder: { borderColor: '#f59e0b' },
  unsafeBorder: { borderColor: '#ef4444' },
  radarScoreValue: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '900',
  },
  radarScoreLabel: {
    color: '#94a3b8',
    fontSize: 8,
    fontWeight: '800',
  },
  radarScoreDetails: {
    flex: 1,
  },
  riskLevelTag: {
    fontSize: 13,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
  safeText: { color: '#10b981' },
  moderateText: { color: '#f59e0b' },
  unsafeText: { color: '#ef4444' },
  radarSubText: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 2,
  },
  modelTag: {
    color: '#38bdf8',
    fontSize: 10,
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier',
    marginTop: 4,
  },
  radarSectionTitle: {
    color: '#cbd5e1',
    fontSize: 13,
    fontWeight: '800',
    marginTop: 8,
    marginBottom: 8,
  },
  zoneCard: {
    backgroundColor: '#0d1829',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1a2e47',
    marginBottom: 8,
  },
  zoneTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  zoneName: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  zoneBadge: {
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 5,
  },
  zoneBadgeText: {
    fontSize: 10,
    fontWeight: '900',
    color: '#ffffff',
  },
  safeBg: { backgroundColor: '#10b981' },
  moderateBg: { backgroundColor: '#f59e0b' },
  unsafeBg: { backgroundColor: '#ef4444' },
  zoneDistanceText: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
  },
  zoneDesc: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 4,
    lineHeight: 15,
  },
  zoneIncidents: {
    color: '#64748b',
    fontSize: 10,
    marginTop: 4,
    fontFamily: Platform.OS === 'android' ? 'monospace' : 'Courier',
  },
  // --- Settings Styles ---
  profileField: {
    color: '#cbd5e1',
    fontSize: 13,
    marginTop: 6,
  },
  btnActionSecondary: {
    backgroundColor: '#112238',
    borderWidth: 1,
    borderColor: '#1e3a5f',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
    marginBottom: 10,
  },
  btnActionText: {
    color: '#38bdf8',
    fontSize: 13,
    fontWeight: '700',
  },
  btnLogoutAction: {
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: '#ef4444',
    padding: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  btnLogoutText: {
    color: '#ef4444',
    fontSize: 13,
    fontWeight: '700',
  },
  // =========================================================================
  // BOTTOM NAVIGATION BAR (FIXED DOCK COMFORTABLY ELEVATED ABOVE ANDROID SOFT KEYS)
  // =========================================================================
  bottomNav: {
    flexDirection: 'row',
    backgroundColor: '#0c1626',
    borderTopWidth: 2,
    borderTopColor: '#1e3350',
    paddingTop: 10,
    elevation: 25,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
  },
  navItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  navItemActive: {
    borderTopWidth: 3,
    borderTopColor: '#00d2ff',
  },
  navIcon: {
    fontSize: 22,
  },
  navText: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 3,
  },
  navTextActive: {
    color: '#00d2ff',
    fontWeight: '900',
  },
  // --- Modal Styles ---
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.85)',
    justifyContent: 'center',
    padding: 16,
  },
  modalScroll: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  modalBox: {
    backgroundColor: '#0d1829',
    borderRadius: 18,
    padding: 20,
    borderWidth: 1.5,
    borderColor: '#1e3a5f',
  },
  modalHeaderTitle: {
    color: '#ffffff',
    fontSize: 17,
    fontWeight: '800',
  },
  modalHeaderSub: {
    color: '#94a3b8',
    fontSize: 11,
    marginTop: 4,
    marginBottom: 10,
    lineHeight: 15,
  },
  inputLabel: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 10,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  modalInput: {
    backgroundColor: '#070e19',
    color: '#ffffff',
    borderWidth: 1,
    borderColor: '#1e3350',
    borderRadius: 8,
    padding: 10,
    fontSize: 13,
  },
  ipHintText: {
    color: '#38bdf8',
    fontSize: 10,
    marginTop: 4,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 18,
  },
  btnModalCancel: {
    flex: 1,
    backgroundColor: '#1b2a40',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnModalCancelText: {
    color: '#94a3b8',
    fontSize: 13,
    fontWeight: '700',
  },
  btnModalSave: {
    flex: 1,
    backgroundColor: '#2563eb',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnModalSaveText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  // --- Fake Call Screen Styles ---
  fakeCallScreen: {
    flex: 1,
    backgroundColor: '#050a12',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 60,
  },
  fakeCallIncoming: {
    alignItems: 'center',
    width: '100%',
  },
  fakeCallActive: {
    alignItems: 'center',
    width: '100%',
  },
  fakeCallAvatar: {
    width: 90,
    height: 90,
    borderRadius: 45,
    backgroundColor: '#1e293b',
    borderWidth: 2,
    borderColor: '#38bdf8',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  fakeCallAvatarText: {
    color: '#38bdf8',
    fontSize: 36,
    fontWeight: '800',
  },
  fakeCallerName: {
    color: '#ffffff',
    fontSize: 26,
    fontWeight: '800',
  },
  fakeCallerNumber: {
    color: '#94a3b8',
    fontSize: 14,
    marginTop: 4,
  },
  fakeCallStatus: {
    color: '#10b981',
    fontSize: 14,
    fontWeight: '700',
    marginTop: 10,
  },
  fakeCallTimer: {
    color: '#10b981',
    fontSize: 20,
    fontWeight: '800',
    marginTop: 10,
  },
  fakeCallNotice: {
    color: '#64748b',
    fontSize: 12,
    marginVertical: 20,
  },
  fakeCallActionRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    width: '80%',
    marginTop: 80,
  },
  btnDeclineCall: {
    backgroundColor: '#dc2626',
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnAcceptCall: {
    backgroundColor: '#10b981',
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnEndCall: {
    backgroundColor: '#dc2626',
    width: 70,
    height: 70,
    borderRadius: 35,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 40,
  },
  fakeCallActionIcon: {
    fontSize: 22,
  },
  fakeCallActionText: {
    color: '#ffffff',
    fontSize: 9,
    fontWeight: '800',
    marginTop: 2,
  },
  firCard: {
    backgroundColor: '#0c1d19',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#10b981',
  },
  firCardHeaderTitle: {
    color: '#34d399',
    fontSize: 14,
    fontWeight: '800',
  },
  firCountTag: {
    color: '#052e16',
    backgroundColor: '#34d399',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    fontSize: 10,
    fontWeight: '900',
  },
  firListItem: {
    backgroundColor: '#071310',
    borderRadius: 10,
    padding: 10,
    marginTop: 8,
    borderWidth: 1,
    borderColor: '#065f46',
  },
  firListRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 3,
  },
  firNumberText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '900',
  },
  firViewTag: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '800',
  },
  firMetaText: {
    color: '#a7f3d0',
    fontSize: 11,
    fontWeight: '600',
    marginBottom: 2,
  },
  firTimeText: {
    color: '#94a3b8',
    fontSize: 10,
  },
  firDetailBlock: {
    backgroundColor: '#07101d',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#1e3a5f',
    marginTop: 10,
    marginBottom: 10,
    gap: 5,
  },
  firDetailLine: {
    color: '#e2e8f0',
    fontSize: 12,
    lineHeight: 17,
  },
  firDetailLabel: {
    color: '#38bdf8',
    fontWeight: '800',
  },
  firRemarksBox: {
    backgroundColor: '#0c1d19',
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: '#10b981',
    marginBottom: 14,
  },
  firRemarksTitle: {
    color: '#34d399',
    fontSize: 11,
    fontWeight: '800',
    marginBottom: 4,
  },
  firRemarksBody: {
    color: '#ecfdf5',
    fontSize: 12,
    lineHeight: 17,
  },
  emptyGuardianCard: {
    backgroundColor: '#0c1626',
    borderRadius: 12,
    padding: 16,
    marginBottom: 14,
    borderWidth: 1,
    borderColor: '#1e3a5f',
    alignItems: 'center',
  },
  emptyGuardianTitle: {
    color: '#38bdf8',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 6,
  },
  emptyGuardianText: {
    color: '#94a3b8',
    fontSize: 12,
    textAlign: 'center',
    lineHeight: 18,
  },
  onboardingDivider: {
    height: 1,
    backgroundColor: '#1e3a5f',
    marginVertical: 14,
  },
  onboardingSectionTitle: {
    color: '#38bdf8',
    fontSize: 13,
    fontWeight: '800',
    marginBottom: 2,
  },
  advancedToggleBtn: {
    marginTop: 10,
    paddingVertical: 8,
  },
  advancedToggleText: {
    color: '#64748b',
    fontSize: 11,
    fontWeight: '700',
  },
  dispatchUnitCard: {
    backgroundColor: '#0a1e36',
    borderRadius: 14,
    padding: 14,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#38bdf8',
  },
  dispatchUnitTitle: {
    color: '#38bdf8',
    fontSize: 14,
    fontWeight: '900',
  },
  dispatchEtaPill: {
    backgroundColor: '#0284c7',
    color: '#ffffff',
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 10,
    fontSize: 11,
    fontWeight: '900',
  },
  dispatchOfficerName: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '800',
    marginTop: 4,
  },
  dispatchOfficerPhone: {
    color: '#cbd5e1',
    fontSize: 12,
    marginTop: 2,
  },
  btnCallGroundOfficer: {
    marginTop: 10,
    backgroundColor: '#10b981',
    borderRadius: 10,
    paddingVertical: 10,
    alignItems: 'center',
  },
  btnCallGroundOfficerText: {
    color: '#052e16',
    fontSize: 13,
    fontWeight: '900',
  },
  guardianSlotHeader: {
    color: '#fbbf24',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 12,
    marginBottom: 4,
    textTransform: 'uppercase',
  },
  guardianWarnBanner: {
    backgroundColor: 'rgba(245, 158, 11, 0.16)',
    borderWidth: 1.5,
    borderColor: '#f59e0b',
    borderRadius: 10,
    padding: 10,
    marginBottom: 10,
  },
  guardianWarnText: {
    color: '#fde68a',
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
  },
  guardianDispatchCard: {
    backgroundColor: '#0c1f30',
    borderWidth: 1.5,
    borderColor: '#38bdf8',
    borderRadius: 12,
    padding: 10,
    marginBottom: 10,
  },
  guardianDispatchTitle: {
    color: '#e0f2fe',
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
    marginBottom: 8,
  },
  guardianDispatchBtnRow: {
    flexDirection: 'row',
    gap: 8,
  },
  btnSendGuardianSms: {
    flex: 1,
    backgroundColor: '#2563eb',
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnSendGuardianWa: {
    flex: 1,
    backgroundColor: '#059669',
    paddingVertical: 9,
    borderRadius: 8,
    alignItems: 'center',
  },
  btnSendGuardianSmsText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '800',
  },
});
