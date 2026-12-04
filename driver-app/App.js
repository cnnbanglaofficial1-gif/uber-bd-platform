import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet, Text, View, TextInput, TouchableOpacity, Platform, Modal,
  ScrollView, Alert, ActivityIndicator, StatusBar, Image, Vibration, Linking,
  Animated, PanResponder, AppState, NativeModules, DeviceEventEmitter
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { AudioModule, RecordingPresets, useAudioPlayer, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import axios from 'axios';
import { io } from 'socket.io-client';
import DriverMap from './DriverMap';
import DriverMenus from './DriverMenus';
import SupportAndSafetyModal from './SupportAndSafetyModal';
import SplashScreen from './SplashScreen';
import ZoddirLogo from './ZoddirLogo';
import { PaymentLogo } from './BrandIcons';
import { STRINGS } from './i18n';

const API = 'https://uber-bd-platform.onrender.com';
const AUTH_KEY = 'zoddir_driver_auth_v1';
const BG_LOC_TASK = 'ZODDIR_DRIVER_BG_LOC';
const FloatingBubble = Platform.OS === 'android' ? NativeModules.FloatingBubbleModule : null;

try {
  TaskManager.defineTask(BG_LOC_TASK, async ({ data, error }) => {
    if (error || !data) return;
  });
} catch {}

const COUNTRIES = [
  { name: 'Bangladesh', code: '+880', flag: '🇧🇩' },
  { name: 'India', code: '+91', flag: '🇮🇳' },
  { name: 'Saudi Arabia', code: '+966', flag: '🇸🇦' },
  { name: 'UAE', code: '+971', flag: '🇦🇪' },
  { name: 'Malaysia', code: '+60', flag: '🇲🇾' },
  { name: 'Singapore', code: '+65', flag: '🇸🇬' },
  { name: 'United Kingdom', code: '+44', flag: '🇬🇧' },
  { name: 'United States', code: '+1', flag: '🇺🇸' }
];

function calcKm(lat1, lon1, lat2, lon2) {
  const R = 6371, dLat = ((lat2 - lat1) * Math.PI) / 180, dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getClosestRoutePoint(lat, lng, coords) {
  if (!coords || coords.length < 2) return { idx: 0, distKm: 999 };
  let minKm = 999, bestIdx = 0;
  for (let i = 0; i < coords.length; i++) {
    const d = calcKm(lat, lng, coords[i][0], coords[i][1]);
    if (d < minKm) { minKm = d; bestIdx = i; }
  }
  return { idx: bestIdx, distKm: minKm };
}

function formatOfferAway(ride, dLoc) {
  if (!ride || !dLoc) return 'Nearby pickup';
  const km = calcKm(dLoc.lat, dLoc.lng, Number(ride.pickup_lat), Number(ride.pickup_lng));
  const mins = Math.max(1, Math.round(km * 3));
  return `${mins} min (${km.toFixed(1)} km) away`;
}

function getServiceLabel(vType) {
  if (vType === 'XL_IC') return 'XL Intercity';
  if (vType === 'CAR_IC') return 'Car Intercity';
  if (vType === 'CNG_IC') return 'CNG Intercity';
  if (vType === 'BIKE_IC') return 'Moto Intercity';
  if (vType === 'PREMIUM') return 'Zoddir Premium';
  if (vType === 'XL') return 'Zoddir XL';
  if (vType === 'CAR') return 'Zoddir Go';
  if (vType === 'CNG') return 'Zoddir CNG';
  return 'Z Ride';
}

try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true })
  });
} catch {}

function OnlineScanner({ title, sub }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: true })).start();
    Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1400, useNativeDriver: true })).start();
  }, []);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.1] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] });
  const sweepX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-120, 260] });
  return (
    <View style={styles.scanCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
        <View style={{ width: 46, height: 46, alignItems: 'center', justifyContent: 'center' }}>
          <Animated.View style={[styles.scanRing, { transform: [{ scale }], opacity }]} />
          <View style={styles.scanCore}><MaterialCommunityIcons name="radar" size={20} color="#0F172A" /></View>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 15 }}>{title}</Text>
          <Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 2 }}>{sub}</Text>
        </View>
      </View>
      <View style={styles.sweepTrack}><Animated.View style={[styles.sweepBar, { transform: [{ translateX: sweepX }] }]} /></View>
    </View>
  );
}

function SlideToComplete({ label, disabled, onComplete }) {
  const panX = useRef(new Animated.Value(0)).current;
  const maxSlideRef = useRef(200);
  const onCompleteRef = useRef(onComplete);
  const disabledRef = useRef(disabled);
  onCompleteRef.current = onComplete;
  disabledRef.current = disabled;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !disabledRef.current,
      onMoveShouldSetPanResponder: (_, g) => !disabledRef.current && Math.abs(g.dx) > 4,
      onPanResponderMove: (_, g) => {
        const clamped = Math.max(0, Math.min(maxSlideRef.current, g.dx));
        panX.setValue(clamped);
      },
      onPanResponderRelease: (_, g) => {
        if (g.dx >= maxSlideRef.current * 0.72 && !disabledRef.current) {
          Animated.timing(panX, { toValue: maxSlideRef.current, duration: 140, useNativeDriver: true }).start(() => {
            panX.setValue(0);
            onCompleteRef.current && onCompleteRef.current();
          });
        } else {
          Animated.spring(panX, { toValue: 0, useNativeDriver: true }).start();
        }
      },
      onPanResponderTerminate: () => {
        Animated.spring(panX, { toValue: 0, useNativeDriver: true }).start();
      }
    })
  ).current;

  return (
    <View
      style={styles.sliderTrack}
      onLayout={(e) => { maxSlideRef.current = Math.max(120, e.nativeEvent.layout.width - 62); }}
    >
      <Text style={styles.sliderLabel}>{disabled ? 'Completing...' : label}</Text>
      <Animated.View {...panResponder.panHandlers} style={[styles.sliderThumb, { transform: [{ translateX: panX }] }]}>
        {disabled ? <ActivityIndicator color="#fff" /> : <Ionicons name="chevron-forward-circle" size={28} color="#fff" />}
      </Animated.View>
    </View>
  );
}

function DriverMainApp() {
  const insets = useSafeAreaInsets();
  const TOP_PAD = Math.max(insets.top + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 8 : 48);
  const BOT_PAD = Math.max(insets.bottom, 8);

  const [showSplash, setShowSplash] = useState(true);
  const [authLoaded, setAuthLoaded] = useState(false);
  const [lang, setLang] = useState('en');
  const t = STRINGS[lang];
  const bn = lang === 'bn';

  const [user, setUser] = useState(null);
  const [token, setToken] = useState('');
  const [isRegister, setIsRegister] = useState(false);
  const [country, setCountry] = useState(COUNTRIES[0]);
  const [countryModal, setCountryModal] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [regVehicle, setRegVehicle] = useState('BIKE');
  const [regPlate, setRegPlate] = useState('');
  const [regReferral, setRegReferral] = useState('');
  const [multiVehicles, setMultiVehicles] = useState([]);
  const [loading, setLoading] = useState(false);

  const [toast, setToast] = useState(null);
  const showToast = (title, msg, iconName = 'checkmark-circle') => {
    setToast({ title, msg, iconName });
    setTimeout(() => setToast(null), 4000);
  };

  const [forgotOpen, setForgotOpen] = useState(false);
  const [fEmail, setFEmail] = useState('');
  const [fCode, setFCode] = useState('');
  const [fNewPass, setFNewPass] = useState('');
  const [fSent, setFSent] = useState(false);

  const [tab, setTab] = useState('HOME');
  const [menuScreen, setMenuScreen] = useState(null);
  const [ssModal, setSsModal] = useState(null);
  const [nightMode, setNightMode] = useState(false);

  const [recordOnTrip, setRecordOnTrip] = useState(false);
  const [isTripRecording, setIsTripRecording] = useState(false);
  const [savedTripAudioUri, setSavedTripAudioUri] = useState(null);
  const tripRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);

  const ringPlayer = useAudioPlayer({ uri: `${API}/api/ringtone.wav` });

  const [isOnline, setIsOnline] = useState(false);
  const [driverLoc, setDriverLoc] = useState({ lat: 23.8103, lng: 90.4125, accuracy: 10 });
  const driverLocRef = useRef({ lat: 23.8103, lng: 90.4125, accuracy: 10 });
  const [recenterCount, setRecenterCount] = useState(0);
  const [availableRides, setAvailableRides] = useState([]);
  const [skippedIds, setSkippedIds] = useState([]);
  const [offerSec, setOfferSec] = useState(10);
  const [activeRide, setActiveRide] = useState(null);
  const [queuedRide, setQueuedRide] = useState(null);
  const activeRideRef = useRef(null);
  const queuedRideRef = useRef(null);
  const isOnlineRef = useRef(false);
  const tokenRef = useRef('');
  const appStateRef = useRef(AppState.currentState);
  const bubbleTimerRef = useRef(null);

  const [routeCoords, setRouteCoords] = useState([]);
  const routeCoordsRef = useRef([]);
  const lastRouteFetchRef = useRef({ key: '', lat: 0, lng: 0, time: 0 });
  const lastPollHashRef = useRef('');

  const [tripSec, setTripSec] = useState(0);
  const [waitSec, setWaitSec] = useState(0);
  const [pendingPayRide, setPendingPayRide] = useState(null);
  const [tripReceipt, setTripReceipt] = useState(null);
  const [driverCancelModal, setDriverCancelModal] = useState(false);

  const [surgeZones, setSurgeZones] = useState([]);
  const [peakHour, setPeakHour] = useState(null);
  const [pubSettings, setPubSettings] = useState({});

  const [pinModal, setPinModal] = useState(false);
  const [riderPinInput, setRiderPinInput] = useState('');

  const [wallet, setWallet] = useState({ balance: 0, total_earned: 0, today_earned: 0, total_withdrawn: 0 });
  const [txns, setTxns] = useState([]);
  const [withdraws, setWithdraws] = useState([]);
  const [duePayments, setDuePayments] = useState([]);
  const [quests, setQuests] = useState([]);

  const notifiedIds = useRef(new Set());
  const canReceiveQueueOffer = activeRide?.status === 'STARTED' && !queuedRide;
  const visibleOffers = (activeRide && !canReceiveQueueOffer) ? [] : availableRides.filter((r) => !skippedIds.includes(r.id) && r.id !== activeRide?.id && r.id !== queuedRide?.id);
  const currentOffer = visibleOffers[0] || null;
  const activeStops = Array.isArray(activeRide?.meta_json?.stops) ? activeRide.meta_json.stops : [];
  const offerStops = Array.isArray(currentOffer?.meta_json?.stops) ? currentOffer.meta_json.stops : [];

  useEffect(() => { activeRideRef.current = activeRide; }, [activeRide]);
  useEffect(() => { queuedRideRef.current = queuedRide; }, [queuedRide]);
  useEffect(() => { isOnlineRef.current = isOnline; }, [isOnline]);
  useEffect(() => { tokenRef.current = token; }, [token]);
  useEffect(() => { routeCoordsRef.current = routeCoords; }, [routeCoords]);

  const saveSession = async (tkn, usr) => {
    try { await AsyncStorage.setItem(AUTH_KEY, JSON.stringify({ token: tkn, user: usr })); } catch {}
  };
  const clearSession = async () => {
    FloatingBubble?.hideBubble?.();
    try { await AsyncStorage.removeItem(AUTH_KEY); } catch {}
    setUser(null); setToken(''); setActiveRide(null); setQueuedRide(null); setPendingPayRide(null); setIsOnline(false);
  };

  useEffect(() => {
    FloatingBubble?.setKeepScreenOn?.(true);
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(AUTH_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed?.token && parsed?.user) {
            setToken(parsed.token);
            setUser(parsed.user);
            setIsOnline(!!parsed.user?.driverProfile?.is_online);
            refreshProfile(parsed.token);
          }
        }
      } catch {}
      setAuthLoaded(true);
    })();
  }, []);

  useEffect(() => {
    const handleOverlayAct = async (act) => {
      if (!act?.action || !act?.rideId) return;
      const rid = Number(act.rideId) || act.rideId;
      if (act.action === 'ACCEPT' && tokenRef.current) {
        acceptRide(rid);
      } else if (act.action === 'DECLINE') {
        declineRide(rid);
      }
    };

    const appSub = AppState.addEventListener('change', async (nextState) => {
      appStateRef.current = nextState;
      if (nextState === 'active') {
        if (bubbleTimerRef.current) { clearTimeout(bubbleTimerRef.current); bubbleTimerRef.current = null; }
        FloatingBubble?.hideBubble?.();
        FloatingBubble?.setKeepScreenOn?.(true);
        try {
          const pending = await FloatingBubble?.consumePendingAction?.();
          if (pending) handleOverlayAct(pending);
        } catch {}
      } else if (nextState === 'background') {
        if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
        bubbleTimerRef.current = setTimeout(() => {
          if (appStateRef.current === 'background' && isOnlineRef.current && tokenRef.current) {
            FloatingBubble?.showBubble?.();
          }
        }, 450);
      }
    });

    const evSub = DeviceEventEmitter.addListener('onOverlayRideAction', handleOverlayAct);
    return () => {
      if (bubbleTimerRef.current) clearTimeout(bubbleTimerRef.current);
      appSub.remove(); evSub.remove();
    };
  }, []);

  const startRingtone = async () => {
    try {
      await setAudioModeAsync({ playsInSilentMode: true, shouldRouteThroughEarpiece: false });
      ringPlayer.loop = true; ringPlayer.volume = 1.0;
      await ringPlayer.seekTo(0); ringPlayer.play();
    } catch { try { ringPlayer.play(); } catch {} }
    try { Vibration.vibrate([0, 600, 350], true); } catch {}
  };

  const stopRingtone = () => {
    try { ringPlayer.loop = false; ringPlayer.pause(); } catch {}
    try { Vibration.cancel(); } catch {}
  };

  useEffect(() => {
    if (activeRide && activeRide.status !== 'STARTED') {
      stopRingtone();
      FloatingBubble?.hideRideOffer?.();
      setAvailableRides([]);
      setSkippedIds([]);
      Notifications.dismissAllNotificationsAsync().catch(() => {});
    }
  }, [activeRide?.id, activeRide?.status]);

  useEffect(() => {
    if (queuedRide) {
      stopRingtone();
      FloatingBubble?.hideRideOffer?.();
      setAvailableRides([]);
    }
  }, [queuedRide?.id]);

  useEffect(() => {
    (async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true, shouldRouteThroughEarpiece: false });
        await Notifications.requestPermissionsAsync();
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('ride-alerts', {
            name: 'Zoddir Ride Alerts', importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 500, 200, 500], sound: 'default'
          });
        }
        await Notifications.setNotificationCategoryAsync('NEW_RIDE', [
          { identifier: 'ACCEPT_NOW', buttonTitle: 'Accept Ride', options: { opensAppToForeground: true } }
        ]);
      } catch {}
    })();
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      setTab('HOME');
      const rId = resp?.notification?.request?.content?.data?.rideId;
      if (resp?.actionIdentifier === 'ACCEPT_NOW' && rId && tokenRef.current) {
        acceptRide(rId);
      }
    });
    return () => { sub.remove(); stopRingtone(); FloatingBubble?.hideBubble?.(); };
  }, []);

  useEffect(() => {
    const syncBgService = async () => {
      if (Constants.appOwnership === 'expo') return;
      try {
        const started = await Location.hasStartedLocationUpdatesAsync(BG_LOC_TASK);
        if (isOnline && !started) {
          const bg = await Location.requestBackgroundPermissionsAsync();
          if (bg.granted) {
            await Location.startLocationUpdatesAsync(BG_LOC_TASK, {
              accuracy: Location.Accuracy.Balanced, timeInterval: 5000,
              foregroundService: { notificationTitle: 'Zoddir Driver Online', notificationBody: 'Listening for ride requests...', notificationColor: '#00D2B8' }
            });
          }
        } else if (!isOnline && started) await Location.stopLocationUpdatesAsync(BG_LOC_TASK);
      } catch {}
    };
    syncBgService();
    if (!isOnline) FloatingBubble?.hideBubble?.();
  }, [isOnline]);

  useEffect(() => {
    const syncTripAudio = async () => {
      if (recordOnTrip && activeRide?.status === 'STARTED' && !isTripRecording) {
        try {
          const p = await AudioModule.requestRecordingPermissionsAsync();
          if (p.granted) {
            await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
            await tripRecorder.prepareToRecordAsync(); tripRecorder.record(); setIsTripRecording(true);
          }
        } catch {}
      } else if (isTripRecording && activeRide?.status !== 'STARTED') {
        try {
          await tripRecorder.stop();
          await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
          if (tripRecorder.uri) setSavedTripAudioUri(tripRecorder.uri);
        } catch {}
        setIsTripRecording(false);
      }
    };
    syncTripAudio();
  }, [activeRide?.status, recordOnTrip]);

  useEffect(() => {
    if (!currentOffer) {
      stopRingtone(); FloatingBubble?.hideRideOffer?.(); setOfferSec(10); return;
    }
    setOfferSec(10);
    startRingtone();

    if (appStateRef.current !== 'active') {
      FloatingBubble?.showRideOffer?.(
        String(currentOffer.id),
        String(currentOffer.estimated_fare),
        getServiceLabel(currentOffer.vehicle_type),
        `${currentOffer.rider_name || 'Rider'} • ${currentOffer.payment_method} • Verified`,
        currentOffer.surge_multiplier > 1 ? `Surge ${currentOffer.surge_multiplier}x included` : '',
        `${formatOfferAway(currentOffer, driverLocRef.current)} • ${currentOffer.pickup_address}`,
        String(currentOffer.drop_address || ''),
        10
      );
    }

    const iv = setInterval(() => {
      setOfferSec((prev) => {
        if (prev <= 1) { clearInterval(iv); stopRingtone(); declineRide(currentOffer.id); return 0; }
        return prev - 1;
      });
    }, 1000);
    return () => { clearInterval(iv); stopRingtone(); FloatingBubble?.hideRideOffer?.(); };
  }, [currentOffer?.id]);

  useEffect(() => {
    if (activeRide?.status === 'STARTED' && activeRide.started_at) {
      const iv = setInterval(() => setTripSec(Math.max(0, Math.floor((Date.now() - new Date(activeRide.started_at).getTime()) / 1000))), 1000);
      return () => clearInterval(iv);
    } else setTripSec(0);
  }, [activeRide?.status, activeRide?.started_at]);

  useEffect(() => {
    if (activeRide?.status === 'ARRIVED' && activeRide.driver_arrived_at) {
      const iv = setInterval(() => setWaitSec(Math.max(0, Math.floor((Date.now() - new Date(activeRide.driver_arrived_at).getTime()) / 1000))), 1000);
      return () => clearInterval(iv);
    } else setWaitSec(0);
  }, [activeRide?.status, activeRide?.driver_arrived_at]);

  // স্মার্ট ০ms লাইভ রুট স্লাইসিং + নতুন রাস্তায় গেলে তাৎক্ষণিক OSRM রি-রাউট
  useEffect(() => {
    if (!activeRide) {
      lastRouteFetchRef.current = { key: '', lat: 0, lng: 0, time: 0 };
      return setRouteCoords([]);
    }
    const stList = Array.isArray(activeRide.meta_json?.stops) ? activeRide.meta_json.stops : [];
    const routeKey = `${activeRide.id}_${activeRide.status}_${activeRide.drop_lat}_${activeRide.drop_lng}_${stList.length}`;
    const prev = lastRouteFetchRef.current;
    const now = Date.now();
    const curCoords = routeCoordsRef.current;

    if (prev.key === routeKey && curCoords.length >= 2) {
      const { idx, distKm } = getClosestRoutePoint(driverLoc.lat, driverLoc.lng, curCoords);
      if (distKm <= 0.04) {
        if (idx > 0) setRouteCoords([[driverLoc.lat, driverLoc.lng], ...curCoords.slice(idx)]);
        if (now - prev.time < 12000) return;
      } else if (now - prev.time < 2500) {
        return;
      }
    }

    lastRouteFetchRef.current = { key: routeKey, lat: driverLoc.lat, lng: driverLoc.lng, time: now };
    const waypoints = ['ACCEPTED', 'ARRIVED'].includes(activeRide.status)
      ? [[driverLoc.lng, driverLoc.lat], [activeRide.pickup_lng, activeRide.pickup_lat]]
      : [[driverLoc.lng, driverLoc.lat], ...stList.map((s) => [s.lng, s.lat]), [activeRide.drop_lng, activeRide.drop_lat]];

    const coordStr = waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';');
    axios.get(`https://router.project-osrm.org/route/v1/driving/${coordStr}?overview=simplified&alternatives=false&geometries=geojson`, { timeout: 3000 })
      .then((r) => {
        if (r.data.routes?.length) {
          const pts = r.data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
          setRouteCoords([[driverLoc.lat, driverLoc.lng], ...pts]);
        }
      })
      .catch(() => {
        if (!curCoords.length) setRouteCoords(waypoints.map(([lng, lat]) => [lat, lng]));
      });
  }, [activeRide?.id, activeRide?.status, activeRide?.drop_lat, activeRide?.drop_lng, activeRide?.meta_json, driverLoc.lat, driverLoc.lng]);

  const loadSurge = () => {
    axios.get(`${API}/api/surge/active`).then((r) => { setSurgeZones(r.data.zones || []); setPeakHour(r.data.peak_hour || null); }).catch(() => {});
    axios.get(`${API}/api/settings/public`).then((r) => { setPubSettings(r.data || {}); }).catch(() => {});
  };

  const triggerRidePopup = async (ride) => {
    if (notifiedIds.current.has(ride.id)) return;
    notifiedIds.current.add(ride.id);
    try {
      await Notifications.scheduleNotificationAsync({
        content: {
          title: `New ${getServiceLabel(ride.vehicle_type)} • BDT ${ride.estimated_fare}`,
          body: `${ride.pickup_address} -> ${ride.drop_address}`,
          data: { rideId: ride.id }, categoryIdentifier: 'NEW_RIDE',
          sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX
        },
        trigger: null
      });
    } catch {}
  };

  const refreshProfile = async (overrideToken = null) => {
    const tkn = overrideToken || tokenRef.current;
    if (!tkn) return;
    try {
      const res = await axios.get(`${API}/api/driver/profile`, { headers: { Authorization: `Bearer ${tkn}` } });
      setUser(res.data.user);
      setIsOnline(!!res.data.user?.driverProfile?.is_online);
      saveSession(tkn, res.data.user);
    } catch (err) {
      if (err.response?.status === 401) {
        Alert.alert('Session Expired', 'Please sign in again.');
        clearSession();
      }
    }
  };

  const loadWallet = async () => {
    const tkn = tokenRef.current;
    if (!tkn) return;
    try {
      const res = await axios.get(`${API}/api/driver/wallet`, { headers: { Authorization: `Bearer ${tkn}` } });
      setWallet(res.data.wallet || { balance: 0, total_earned: 0, today_earned: 0, total_withdrawn: 0 });
      setTxns(res.data.transactions || []); setWithdraws(res.data.withdraws || []); setDuePayments(res.data.duePayments || []);
    } catch {}
  };

  const loadQuests = async () => {
    const tkn = tokenRef.current;
    if (!tkn) return;
    try {
      const res = await axios.get(`${API}/api/driver/quests`, { headers: { Authorization: `Bearer ${tkn}` } });
      setQuests(res.data.quests || []);
    } catch {}
  };

  useEffect(() => {
    if (!user?.id || !token) return;
    loadWallet(); loadQuests(); loadSurge();
    const socket = io(API, { transports: ['websocket'] });
    socket.on('connect', () => socket.emit('join_room', { role: 'DRIVER', userId: user.id }));
    socket.on('new_ride_request', (ride) => {
      const cur = activeRideRef.current;
      if (cur && (cur.status !== 'STARTED' || queuedRideRef.current)) return;
      setAvailableRides((prev) => [ride, ...prev.filter((r) => r.id !== ride.id)]);
      triggerRidePopup(ride);
    });
    socket.on('ride_offer_cancelled', ({ id }) => {
      setAvailableRides((prev) => prev.filter((r) => r.id !== id));
    });

    socket.on('ride_route_updated', (data) => {
      setActiveRide((prev) => ({ ...(prev || {}), ...data.ride }));
      if (data.route_coords) setRouteCoords(data.route_coords);
      try { Vibration.vibrate([0, 400, 200, 400]); } catch {}
      showToast('Route Updated by Rider', `New Fare: BDT ${data.new_fare}`, 'map');
    });

    socket.on('ride_cancelled', (cRide) => {
      stopRingtone(); FloatingBubble?.hideRideOffer?.();
      if (queuedRideRef.current && cRide?.id === queuedRideRef.current.id) {
        setQueuedRide(null);
        showToast('Queued Ride Cancelled', 'Next rider cancelled the trip.', 'close-circle');
      } else {
        setActiveRide(null); setPinModal(false); setDriverCancelModal(false);
        showToast('Trip Cancelled', 'The trip was cancelled.', 'close-circle');
      }
    });

    let watchSub = null;
    const startLiveWatch = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status !== 'granted') return;
        const pushCoords = (loc) => {
          const coords = { lat: loc.coords.latitude, lng: loc.coords.longitude, accuracy: loc.coords.accuracy || 10 };
          driverLocRef.current = coords; setDriverLoc(coords);
          const curRide = activeRideRef.current;
          const qRide = queuedRideRef.current;
          if (isOnlineRef.current || curRide) {
            socket.emit('driver_location_update', {
              driverId: user.id, vehicleType: user.driverProfile?.vehicle_type || 'BIKE',
              lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy,
              activeRideId: curRide?.id || null,
              riderId: curRide?.rider_id || qRide?.rider_id || null,
              isStarted: curRide?.status === 'STARTED'
            });
          }
        };
        const initLoc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
        pushCoords(initLoc);
        watchSub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 8 },
          pushCoords
        );
      } catch {}
    };
    startLiveWatch();

    const surgeTimer = setInterval(loadSurge, 15000);

    const pollActive = async () => {
      try {
        const act = await axios.get(`${API}/api/rides/my-active`, { headers: { Authorization: `Bearer ${token}` } });
        const actRide = act.data.ride || null;
        const qRide = act.data.queued_ride || null;
        const pendPay = act.data.pending_payment_ride || null;

        const pollSig = JSON.stringify({ a: actRide?.id + '_' + actRide?.status + '_' + actRide?.drop_lat + '_' + actRide?.estimated_fare, q: qRide?.id + '_' + qRide?.status, p: pendPay?.id });
        if (pollSig !== lastPollHashRef.current) {
          lastPollHashRef.current = pollSig;
          setActiveRide(actRide);
          setQueuedRide(qRide);
          if (!actRide && pendPay) setPendingPayRide(pendPay);
          else if (!pendPay) setPendingPayRide(null);
        }

        const allowOffers = isOnlineRef.current && (!actRide || (actRide.status === 'STARTED' && !qRide));
        if (allowOffers) {
          const curLoc = driverLocRef.current;
          const av = await axios.get(`${API}/api/rides/available?lat=${curLoc.lat}&lng=${curLoc.lng}`, { headers: { Authorization: `Bearer ${token}` } });
          const fetched = av.data.rides || [];
          setAvailableRides((prev) => (JSON.stringify(prev.map(x => x.id)) === JSON.stringify(fetched.map(x => x.id)) ? prev : fetched));
          if (fetched.length) triggerRidePopup(fetched[0]);
        } else {
          setAvailableRides((prev) => (prev.length ? [] : prev));
        }
      } catch {}
    };
    pollActive();
    const pollTimer = setInterval(pollActive, 3500);

    return () => {
      socket.disconnect();
      if (watchSub) watchSub.remove();
      clearInterval(pollTimer);
      clearInterval(surgeTimer);
    };
  }, [user?.id, token]);

  const handleAuth = async (chosenVehicle = null) => {
    if (!phone || !password) return Alert.alert('Required', 'Enter mobile & password');
    setLoading(true);
    try {
      const ep = isRegister ? '/api/auth/register' : '/api/auth/login';
      const formattedPhone = phone.startsWith('+') ? phone : `${country.code}${phone.replace(/^0+/, '')}`;
      const payload = isRegister
        ? { name: name || 'Driver', email, phone: formattedPhone, password, role: 'DRIVER', vehicle_type: regVehicle, plate_number: regPlate, referral_phone: regReferral }
        : { phone, dial_code: country.code, password, role: 'DRIVER', vehicle_type: chosenVehicle || undefined };
      const res = await axios.post(`${API}${ep}`, payload);
      if (res.data.choose_vehicle) { setMultiVehicles(res.data.vehicles); setLoading(false); return; }
      setMultiVehicles([]); setToken(res.data.token); setUser(res.data.user);
      setIsOnline(!!res.data.user?.driverProfile?.is_online);
      await saveSession(res.data.token, res.data.user);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Auth failed'); }
    setLoading(false);
  };

  const sendForgotCode = async () => {
    if (!fEmail) return Alert.alert('Required', 'Enter email');
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/auth/forgot-password`, { email: fEmail, role: 'DRIVER' });
      setFSent(true); Alert.alert('Sent', res.data.message);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const submitResetPassword = async () => {
    if (!fCode || !fNewPass) return Alert.alert('Required', 'Enter code & new password');
    setLoading(true);
    try {
      await axios.post(`${API}/api/auth/reset-password`, { email: fEmail, role: 'DRIVER', code: fCode, new_password: fNewPass });
      Alert.alert('Success', 'Password changed!');
      setForgotOpen(false); setFSent(false); setFCode(''); setFNewPass('');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Invalid code'); }
    setLoading(false);
  };

  const toggleOnline = async (val) => {
    try {
      await axios.post(`${API}/api/driver/status`, { is_online: val }, { headers: { Authorization: `Bearer ${token}` } });
      setIsOnline(val);
      if (!val) {
        stopRingtone(); FloatingBubble?.hideBubble?.(); FloatingBubble?.hideRideOffer?.();
        setAvailableRides([]); setSkippedIds([]);
      } else if (FloatingBubble) {
        const canDraw = await FloatingBubble.canDrawOverlays();
        if (!canDraw) {
          Alert.alert(
            bn ? 'ফ্লোটিং Z আইকন পারমিশন' : 'Enable Floating Z Bubble',
            bn ? 'অ্যাপ মিনিমাইজ করলে ভাসমান গোল Z আইকন ও রাইড পপ-আপ পেতে "Display over other apps" পারমিশন চালু করুন।' : 'Allow "Display over other apps" so the floating Z icon & ride popup appear over other apps when minimized.',
            [
              { text: bn ? 'পরে' : 'Later', style: 'cancel' },
              { text: bn ? 'সেটিংস খুলুন' : 'Allow Now', onPress: () => FloatingBubble.requestOverlayPermission() }
            ]
          );
        }
      }
    } catch (err) {
      Alert.alert('Notice', err.response?.data?.error || 'Approval required');
      refreshProfile();
    }
  };

  const acceptRide = async (id) => {
    const cur = activeRideRef.current;
    if (cur && (cur.status !== 'STARTED' || queuedRideRef.current)) return;
    stopRingtone(); FloatingBubble?.hideRideOffer?.(); setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${id}/accept`, {
        lat: driverLocRef.current.lat, lng: driverLocRef.current.lng
      }, { headers: { Authorization: `Bearer ${tokenRef.current}` } });
      if (res.data.is_queued) {
        setQueuedRide(res.data.ride);
        showToast(bn ? '২য় ট্রিপ যুক্ত হয়েছে!' : 'Next Trip Queued!', bn ? '১ম ট্রিপ শেষ হওয়ার পর এটি চালু হবে।' : 'Starts after you complete the current trip.', 'layers');
      } else {
        setActiveRide(res.data.ride);
      }
      setAvailableRides([]); setSkippedIds([]);
      Notifications.dismissAllNotificationsAsync().catch(() => {});
    } catch (err) { Alert.alert('Unavailable', err.response?.data?.error || 'Ride taken'); }
    setLoading(false);
  };

  const declineRide = async (id) => {
    const numId = Number(id) || id;
    stopRingtone(); FloatingBubble?.hideRideOffer?.();
    setSkippedIds((prev) => [...prev, numId]);
    setAvailableRides((prev) => prev.filter((r) => r.id !== numId));
    try { await axios.post(`${API}/api/rides/${numId}/decline`, {}, { headers: { Authorization: `Bearer ${tokenRef.current}` } }); } catch {}
  };

  const markArrived = async () => {
    if (!activeRide) return;
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${activeRide.id}/arrived`, {}, { headers: { Authorization: `Bearer ${token}` } });
      setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride }));
      showToast('Arrived at Pickup', 'Rider notified. Waiting fee timer started.', 'location');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const verifyPinAndStart = async () => {
    if (!riderPinInput || riderPinInput.length < 4) return Alert.alert('PIN Required', 'Enter 4-digit Rider PIN');
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${activeRide.id}/start`, {
        pin: riderPinInput, lat: driverLocRef.current.lat, lng: driverLocRef.current.lng
      }, { headers: { Authorization: `Bearer ${token}` } });
      setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride }));
      setPinModal(false); setRiderPinInput('');
    } catch (err) { Alert.alert('Wrong PIN', err.response?.data?.error || 'Invalid PIN'); }
    setLoading(false);
  };

  const driverCancelTrip = async (reason, targetRideId = null) => {
    const rid = targetRideId || activeRide?.id;
    if (!rid) return;
    setLoading(true);
    try {
      await axios.post(`${API}/api/rides/${rid}/cancel`, { reason }, { headers: { Authorization: `Bearer ${token}` } });
      if (queuedRideRef.current && rid === queuedRideRef.current.id) {
        setQueuedRide(null);
      } else {
        setActiveRide(null);
      }
      setDriverCancelModal(false);
      showToast('Trip Cancelled', bn ? 'ট্রিপ বাতিল হয়েছে' : 'You cancelled the trip.', 'close-circle');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Cannot cancel'); }
    setLoading(false);
  };

  const completeRide = async () => {
    if (!activeRide) return;
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${activeRide.id}/complete`, {
        lat: driverLocRef.current.lat, lng: driverLocRef.current.lng
      }, { headers: { Authorization: `Bearer ${token}` } });
      const completed = { ...res.data.ride, new_balance: res.data.wallet_balance };
      const nextQ = queuedRideRef.current;
      setActiveRide(nextQ || null);
      setQueuedRide(null);
      lastRouteFetchRef.current = { key: '', lat: 0, lng: 0, time: 0 };
      loadWallet(); loadQuests();
      if (res.data.due_suspended) {
        refreshProfile();
        Alert.alert(bn ? 'আইডি সাময়িক বন্ধ' : 'Due Limit Reached', bn ? 'আপনার Due সীমা অতিক্রম করায় আইডি সাসপেন্ড হয়েছে। অনুগ্রহ করে Due পরিশোধ করুন।' : 'Your cash due limit was reached. Please settle your due in Wallet to go online again.');
      }
      if (res.data.quest_rewards?.length) {
        const qMsg = res.data.quest_rewards.map((q) => `${q.title}: +৳${q.bonus_amount}`).join(', ');
        showToast('Quest Bonus Earned!', qMsg, 'trophy');
      }
      if (completed.payment_method !== 'CASH' && completed.payment_status === 'PENDING') {
        setPendingPayRide(completed);
      } else {
        setTripReceipt(completed);
      }
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const confirmDigitalPaymentReceived = async () => {
    if (!pendingPayRide) return;
    setLoading(true);
    try {
      await axios.post(`${API}/api/rides/${pendingPayRide.id}/confirm-payment`, {}, { headers: { Authorization: `Bearer ${token}` } });
      const doneRide = { ...pendingPayRide, payment_status: 'PAID' };
      setPendingPayRide(null);
      setTripReceipt(doneRide);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const openGoogleMapsNav = () => {
    if (!activeRide) return;
    if (['ACCEPTED', 'ARRIVED'].includes(activeRide.status)) {
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${activeRide.pickup_lat},${activeRide.pickup_lng}`);
    } else {
      const wp = activeStops.map((s) => `${s.lat},${s.lng}`).join('|');
      const wpParam = wp ? `&waypoints=${encodeURIComponent(wp)}` : '';
      Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${activeRide.drop_lat},${activeRide.drop_lng}${wpParam}`);
    }
  };

  if (showSplash || !authLoaded) return <SplashScreen onFinish={() => setShowSplash(false)} isDriver={true} />;

  if (!user) {
    return (
      <View style={[styles.authWrap, { paddingBottom: BOT_PAD }]}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <View style={styles.authBanner}><ZoddirLogo size={84} /><Text style={{ fontSize: 12, color: '#A3E635', marginTop: 4, fontWeight: '700' }}>{t.brandSub}</Text></View>
        <ScrollView style={{ padding: 22 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
          {isRegister && (
            <>
              <TextInput style={styles.input} placeholder={t.fullName} value={name} onChangeText={setName} />
              <TextInput style={styles.input} placeholder={bn ? 'ইমেইল ঠিকানা' : 'Email Address'} keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} />
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 6 }}>{t.selectVehType}</Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
                {['BIKE', 'CNG', 'CAR', 'XL'].map((v) => (
                  <TouchableOpacity key={v} onPress={() => setRegVehicle(v)} style={[styles.vChip, regVehicle === v && { backgroundColor: '#0F172A' }]}><Text style={{ color: regVehicle === v ? '#00D2B8' : '#0F172A', fontWeight: '800', fontSize: 12 }}>{v}</Text></TouchableOpacity>
                ))}
              </View>
              <TextInput style={styles.input} placeholder={t.platePh} value={regPlate} onChangeText={setRegPlate} />
              <TextInput style={styles.input} placeholder={bn ? 'রেফারেল ড্রাইভারের ফোন নম্বর (ঐচ্ছিক)' : 'Referral Driver Phone (Optional)'} keyboardType="phone-pad" value={regReferral} onChangeText={setRegReferral} />
            </>
          )}
          <View style={styles.phoneRow}>
            <TouchableOpacity style={styles.flagBox} onPress={() => setCountryModal(true)}><Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>{country.flag} {country.code} ▾</Text></TouchableOpacity>
            <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} placeholder={t.mobilePh} keyboardType="phone-pad" value={phone} onChangeText={(tx) => { setPhone(tx); setMultiVehicles([]); }} />
          </View>
          <TextInput style={[styles.input, { marginTop: 12 }]} placeholder={t.passPh} secureTextEntry value={password} onChangeText={setPassword} />

          {!isRegister && <TouchableOpacity onPress={() => setForgotOpen(true)} style={{ alignSelf: 'flex-end', marginBottom: 8 }}><Text style={{ color: '#00D2B8', fontWeight: '700', fontSize: 13 }}>{t.forgotPass}</Text></TouchableOpacity>}
          {multiVehicles.length > 0 && (
            <View style={{ marginBottom: 12 }}>
              <Text style={{ fontWeight: '800', color: '#0F172A', marginBottom: 6 }}>Select Vehicle ID:</Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>{multiVehicles.map((mv) => <TouchableOpacity key={mv} style={[styles.vChip, { backgroundColor: '#00D2B8' }]} onPress={() => handleAuth(mv)}><Text style={{ fontWeight: '900', color: '#0F172A' }}>{mv}</Text></TouchableOpacity>)}</View>
            </View>
          )}
          <TouchableOpacity style={styles.navyBtn} onPress={() => handleAuth()} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{isRegister ? t.regBtn : t.loginBtn}</Text>}</TouchableOpacity>
          <TouchableOpacity onPress={() => { setIsRegister(!isRegister); setMultiVehicles([]); }} style={{ marginTop: 16, alignItems: 'center', marginBottom: 30 }}><Text style={{ color: '#00D2B8', fontWeight: '800' }}>{isRegister ? t.haveAcc : t.newAcc}</Text></TouchableOpacity>
        </ScrollView>

        <Modal visible={countryModal} transparent animationType="slide">
          <View style={styles.modalBg}><View style={styles.receiptCard}><Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 10 }}>{t.selectCountry}</Text><ScrollView style={{ maxHeight: 300 }}>{COUNTRIES.map((c) => <TouchableOpacity key={c.code} style={{ paddingVertical: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' }} onPress={() => { setCountry(c); setCountryModal(false); }}><Text style={{ fontSize: 16, fontWeight: '700' }}>{c.flag}  {c.name} ({c.code})</Text></TouchableOpacity>)}</ScrollView><TouchableOpacity style={[styles.navyBtn, { marginTop: 10 }]} onPress={() => setCountryModal(false)}><Text style={styles.navyBtnTxt}>Close</Text></TouchableOpacity></View></View>
        </Modal>

        <Modal visible={forgotOpen} transparent animationType="slide">
          <View style={styles.modalBg}>
            <View style={styles.receiptCard}>
              <Text style={{ fontSize: 20, fontWeight: '800', marginBottom: 10 }}>{t.resetTitle}</Text>
              <TextInput style={styles.input} placeholder="Email Address" keyboardType="email-address" autoCapitalize="none" value={fEmail} onChangeText={setFEmail} />
              {!fSent ? <TouchableOpacity style={styles.navyBtn} onPress={sendForgotCode} disabled={loading}><Text style={styles.navyBtnTxt}>{t.sendCode}</Text></TouchableOpacity> : (<><TextInput style={styles.input} placeholder={t.codePh} keyboardType="number-pad" value={fCode} onChangeText={setFCode} /><TextInput style={styles.input} placeholder={t.newPassPh} secureTextEntry value={fNewPass} onChangeText={setFNewPass} /><TouchableOpacity style={styles.navyBtn} onPress={submitResetPassword} disabled={loading}><Text style={styles.navyBtnTxt}>{t.resetBtn}</Text></TouchableOpacity></>)}
              <TouchableOpacity style={{ padding: 12, alignItems: 'center' }} onPress={() => setForgotOpen(false)}><Text style={{ fontWeight: '700' }}>Close</Text></TouchableOpacity>
            </View>
          </View>
        </Modal>
      </View>
    );
  }

  const dp = user.driverProfile || {};
  const isVerified = !!dp.is_approved;
  const isDueSuspended = !!dp.due_suspended;
  const themeBg = nightMode ? '#0F172A' : '#fff';
  const themeTxt = nightMode ? '#f8fafc' : '#0F172A';
  const timerTxt = `${String(Math.floor(tripSec / 60)).padStart(2, '0')}:${String(tripSec % 60).padStart(2, '0')}`;

  const graceSec = Number(pubSettings.waiting_grace_min || 3) * 60;
  const waitRate = Number(pubSettings.waiting_per_min_rate || 3.0);
  const extraWaitMin = waitSec > graceSec ? Math.floor((waitSec - graceSec) / 60) : 0;
  const curWaitingFee = (extraWaitMin * waitRate).toFixed(2);
  const fb = tripReceipt?.meta_json?.fare_breakdown || {};
  const routeFitKey = activeRide ? `${activeRide.id}_${activeRide.status}_${activeRide.drop_lat}_${activeRide.drop_lng}_${activeStops.length}` : '';
  return (
    <View style={{ flex: 1, backgroundColor: themeBg }}>
      <StatusBar barStyle={nightMode ? 'light-content' : 'dark-content'} />

      {tab === 'HOME' && (
        <View style={{ flex: 1 }}>
          {(!isVerified || isDueSuspended) && !activeRide ? (
            <ScrollView style={{ flex: 1, paddingTop: TOP_PAD }} keyboardShouldPersistTaps="handled">
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 18 }}>
                <TouchableOpacity style={styles.roundIcon} onPress={() => setMenuScreen('ACCOUNT')}><Ionicons name="settings-outline" size={20} color="#0F172A" /></TouchableOpacity>
              </View>
              <View style={{ padding: 20 }}>
                <Text style={{ fontSize: 28, fontWeight: '900', color: themeTxt }}>{t.cannotOnline}</Text>
                <View style={styles.alertBox}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                    <Ionicons name="warning" size={22} color="#dc2626" />
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', fontSize: 16 }}>
                        {isDueSuspended ? (bn ? 'Due সীমা অতিক্রম — আইডি সাসপেন্ড' : 'Due Limit Exceeded (Suspended)') : t.reqAction}
                      </Text>
                      <Text style={{ fontSize: 12, color: '#dc2626' }}>
                        {isDueSuspended ? (bn ? `আপনার Due: ৳${Math.abs(Number(wallet.balance || 0)).toFixed(0)} — পরিশোধ করলে অটো চালু হবে` : `Wallet Due: ৳${Math.abs(Number(wallet.balance || 0)).toFixed(0)} — Pay to auto-reactivate`) : t.resolveFirst}
                      </Text>
                    </View>
                  </View>
                  {isDueSuspended ? (
                    <TouchableOpacity style={styles.actionRow} onPress={() => setMenuScreen('PAY_DUE')}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontWeight: '800', fontSize: 15, color: '#e11d48' }}>{t.payDueNow}</Text>
                        <Text style={{ fontSize: 12, color: '#64748b' }}>
                          {bn ? `সর্বনিম্ন ৳${pubSettings.min_due_reactivate_pay || 500} পেমেন্ট অ্যাপ্রুভ হলেই অনলাইন হতে পারবেন` : `Pay min ৳${pubSettings.min_due_reactivate_pay || 500} to auto-reactivate`}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={20} color="#e11d48" />
                    </TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={styles.actionRow} onPress={() => setMenuScreen('DOCUMENTS')}>
                      <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 15 }}>{dp.verification_status === 'REJECTED' ? `${t.docsRejected}: ${dp.rejection_reason || ''}` : t.docsPending}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{t.uploadDocsHint}</Text></View>
                      <Ionicons name="chevron-forward" size={20} color="#0F172A" />
                    </TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity style={styles.grayPill} onPress={() => { refreshProfile(); loadWallet(); }}><Ionicons name="refresh" size={16} color="#0F172A" /><Text style={{ fontWeight: '800' }}>{t.refreshStatus}</Text></TouchableOpacity>
              </View>
              <View style={{ height: 220, marginHorizontal: 16, borderRadius: 20, overflow: 'hidden', marginBottom: 20 }}><DriverMap driverLoc={driverLoc} dark={nightMode} /></View>
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>
              <DriverMap
                driverLoc={driverLoc}
                pickup={activeRide ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng } : null}
                drop={activeRide ? { lat: activeRide.drop_lat, lng: activeRide.drop_lng } : null}
                stops={activeStops} routeCoords={routeCoords} routeFitKey={routeFitKey} surgeZones={surgeZones} isOnline={isOnline} recenterCount={recenterCount} dark={nightMode}
                onSurgeTap={(z) => showToast(`${z.name} Surge`, `Inner: ${z.mult_1}x | Outer: ${z.mult_2}x`, 'flash')}
              />

              {toast && (
                <View style={[styles.customToast, { top: TOP_PAD + 54 }]}>
                  <View style={styles.toastIconCircle}><Ionicons name={toast.iconName} size={20} color="#0F172A" /></View>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>{toast.title}</Text>
                    <Text style={{ color: '#cbd5e1', fontSize: 11 }}>{toast.msg}</Text>
                  </View>
                </View>
              )}

              <View style={[styles.mapFloating, { top: TOP_PAD }]}>
                <TouchableOpacity style={styles.roundIcon} onPress={() => setMenuScreen('PROFILE')}>
                  {user.avatar_url ? <Image source={{ uri: user.avatar_url }} style={{ width: 38, height: 38, borderRadius: 19 }} /> : <Ionicons name="person" size={20} color="#0F172A" />}
                </TouchableOpacity>
                <TouchableOpacity style={styles.earnBadge} onPress={() => setMenuScreen('WALLET')}>
                  <Text style={{ color: '#00D2B8', fontSize: 10, fontWeight: '800' }}>{bn ? 'আজ' : 'Today'}</Text>
                  <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 15 }}>৳ {wallet.today_earned || '0.00'}</Text>
                  {Number(wallet.balance) < 0 && <View style={styles.dueDot} />}
                </TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#0F172A' }]} onPress={() => setSsModal('SAFETY')}><Ionicons name="shield-checkmark" size={20} color={isTripRecording ? '#fb7185' : '#00D2B8'} /></TouchableOpacity>
                  <TouchableOpacity style={styles.roundIcon} onPress={() => setRecenterCount((c) => c + 1)}><Ionicons name="locate" size={22} color="#0F172A" /></TouchableOpacity>
                </View>
              </View>

              {peakHour && !activeRide && (
                <View style={[styles.peakFloating, { top: TOP_PAD + 52 }]}>
                  <Ionicons name="flame" size={14} color="#0F172A" />
                  <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{peakHour.title}: {peakHour.multiplier}x ({peakHour.start_time}-{peakHour.end_time})</Text>
                </View>
              )}

              <View style={[styles.homeSheet, { backgroundColor: themeBg, paddingBottom: Math.max(insets.bottom + 12, 18) }]}>
                {currentOffer ? (
                  <View style={styles.offerCard}>
                    <View style={styles.offerTopRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                        <View style={styles.offerSvcPill}>
                          <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{getServiceLabel(currentOffer.vehicle_type)}</Text>
                        </View>
                        <View style={styles.offerExcPill}>
                          <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 12 }}>
                            {activeRide?.status === 'STARTED' ? 'Next Queued Ride' : 'Exclusive'}
                          </Text>
                        </View>
                      </View>
                      <TouchableOpacity style={styles.offerCloseBtn} onPress={() => declineRide(currentOffer.id)}>
                        <Ionicons name="close" size={20} color="#CBD5E1" />
                      </TouchableOpacity>
                    </View>

                    <Text style={styles.offerFare}>৳ {currentOffer.estimated_fare} BDT</Text>

                    <View style={styles.offerMetaRow}>
                      <PaymentLogo method={currentOffer.payment_method} size={22} />
                      <Text style={{ color: '#94A3B8', fontSize: 12, fontWeight: '700', flex: 1 }}>
                        {currentOffer.rider_name || 'Rider'} • ★ {currentOffer.rider_rating || '4.9'} • Verified
                      </Text>
                    </View>

                    {currentOffer.surge_multiplier > 1 && (
                      <Text style={{ color: '#A3E635', fontSize: 12, fontWeight: '800', marginTop: 4 }}>
                        ⚡ Surge {currentOffer.surge_multiplier}x included
                      </Text>
                    )}

                    <View style={styles.offerRouteBox}>
                      <ScrollView style={{ maxHeight: 90 }} showsVerticalScrollIndicator={false}>
                        <View style={styles.routeIconRow}>
                          <View style={styles.dotTeal} />
                          <View style={{ flex: 1 }}>
                            <Text style={{ color: '#00D2B8', fontSize: 11, fontWeight: '800' }}>{formatOfferAway(currentOffer, driverLoc)}</Text>
                            <Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }} numberOfLines={2}>Pickup: {currentOffer.pickup_address}</Text>
                          </View>
                        </View>
                        {offerStops.map((st, idx) => (
                          <View key={idx} style={styles.routeIconRow}>
                            <View style={[styles.stopBadgeSmall, { backgroundColor: '#00D2B8' }]}><Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900' }}>{idx + 1}</Text></View>
                            <Text style={{ color: '#A3E635', fontSize: 12, flex: 1 }} numberOfLines={1}>{st.address}</Text>
                          </View>
                        ))}
                        <View style={[styles.routeIconRow, { marginTop: 6 }]}>
                          <View style={[styles.sqNavy, { backgroundColor: '#A3E635' }]} />
                          <Text style={{ color: '#E2E8F0', fontSize: 13, fontWeight: '700', flex: 1 }} numberOfLines={2}>Dropoff: {currentOffer.drop_address}</Text>
                        </View>
                      </ScrollView>
                    </View>

                    <View style={{ height: 4, backgroundColor: '#1E293B', borderRadius: 4, overflow: 'hidden', marginBottom: 10 }}>
                      <View style={{ height: 4, backgroundColor: '#A3E635', width: `${offerSec * 10}%` }} />
                    </View>

                    <TouchableOpacity style={styles.offerAcceptBtn} onPress={() => acceptRide(currentOffer.id)}>
                      <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>ACCEPT ({offerSec}s)</Text>
                    </TouchableOpacity>
                  </View>
                ) : activeRide ? (
                  <ScrollView style={{ maxHeight: queuedRide ? 340 : 300 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
                    <View style={{ gap: 10 }}>
                      <View style={styles.stepRow}>
                        {[{ s: 'ACCEPTED', lbl: '1. Pickup' }, { s: 'ARRIVED', lbl: '2. Arrived' }, { s: 'STARTED', lbl: '3. On Trip' }].map((st) => {
                          const cur = activeRide.status === st.s;
                          return <View key={st.s} style={[styles.stepPill, cur && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 11, fontWeight: '800', color: cur ? '#00D2B8' : '#64748b' }}>{st.lbl}</Text></View>;
                        })}
                      </View>

                      {activeRide.status === 'ARRIVED' && (
                        <View style={styles.waitTimerBar}>
                          <View>
                            <Text style={{ color: '#A3E635', fontWeight: '800', fontSize: 12 }}>{waitSec <= graceSec ? `Free Waiting (${Math.floor((graceSec - waitSec) / 60)}m left)` : `Waiting Fee: +৳${curWaitingFee}`}</Text>
                            <Text style={{ color: '#cbd5e1', fontSize: 10 }}>Rate: ৳{waitRate}/min after {pubSettings.waiting_grace_min || 3} min</Text>
                          </View>
                          <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>{String(Math.floor(waitSec / 60)).padStart(2, '0')}:{String(waitSec % 60).padStart(2, '0')}</Text>
                        </View>
                      )}

                      {activeRide.status === 'STARTED' && (
                        <View style={styles.liveTimerBar}>
                          <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 12 }}>{isTripRecording ? 'REC • ' : ''}{getServiceLabel(activeRide.vehicle_type)}</Text>
                          <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 16 }}>{timerTxt}</Text>
                        </View>
                      )}

                      <View style={styles.riderStrip}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontWeight: '800', fontSize: 16, color: '#0F172A' }}>{activeRide.rider_name || 'Rider'} • {getServiceLabel(activeRide.vehicle_type)}</Text>
                          <View style={styles.routeIconRow}><View style={styles.dotTeal} /><Text style={{ fontSize: 12, color: '#059669', fontWeight: '700', flex: 1 }} numberOfLines={2}>Pickup: {activeRide.pickup_address}</Text></View>
                          {activeStops.map((st, idx) => (
                            <View key={idx} style={styles.routeIconRow}><View style={styles.stopBadgeSmall}><Text style={{ color: '#A3E635', fontSize: 9, fontWeight: '900' }}>{idx + 1}</Text></View><Text style={{ fontSize: 12, color: '#0F172A', fontWeight: '700', flex: 1 }} numberOfLines={1}>{st.address}</Text></View>
                          ))}
                          <View style={styles.routeIconRow}><View style={styles.sqNavy} /><Text style={{ fontSize: 12, color: '#0F172A', fontWeight: '800', flex: 1 }} numberOfLines={2}>Drop: {activeRide.drop_address}</Text></View>
                          {activeRide.surge_multiplier > 1 && <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 3 }}><Ionicons name="flash" size={12} color="#ea580c" /><Text style={{ fontSize: 11, color: '#ea580c', fontWeight: '800' }}>Surge {activeRide.surge_multiplier}x Applied</Text></View>}
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}>
                            <PaymentLogo method={activeRide.payment_method} size={22} />
                            <Text style={{ fontSize: 14, fontWeight: '900', color: '#059669' }}>৳{Number(activeRide.final_fare) > 0 ? activeRide.final_fare : activeRide.estimated_fare}</Text>
                          </View>
                        </View>
                        <View style={{ gap: 6, marginLeft: 8 }}>
                          <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#A3E635' }]} onPress={() => Linking.openURL(`tel:${activeRide.rider_phone}`)}><Ionicons name="call" size={18} color="#0F172A" /></TouchableOpacity>
                          <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#0F172A' }]} onPress={openGoogleMapsNav}><Ionicons name="navigate" size={18} color="#00D2B8" /></TouchableOpacity>
                        </View>
                      </View>

                      {activeRide.status === 'ACCEPTED' && (
                        <>
                          <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity style={[styles.tealGoBtn, { flex: 1, backgroundColor: '#0F172A' }]} onPress={markArrived} disabled={loading}><Ionicons name="location" size={18} color="#A3E635" /><Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 14 }}>{bn ? 'আমি পৌঁছেছি' : "I've Arrived"}</Text></TouchableOpacity>
                            <TouchableOpacity style={[styles.tealGoBtn, { flex: 1 }]} onPress={() => setPinModal(true)} disabled={loading}><Ionicons name="key" size={18} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 14 }}>{t.startTrip} (PIN)</Text></TouchableOpacity>
                          </View>
                          <TouchableOpacity style={styles.cancelRedBtn} onPress={() => setDriverCancelModal(true)} disabled={loading}>
                            <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 13 }}>{bn ? 'ট্রিপ বাতিল করুন' : 'Cancel Trip'}</Text>
                          </TouchableOpacity>
                        </>
                      )}

                      {activeRide.status === 'ARRIVED' && (
                        <>
                          <TouchableOpacity style={styles.tealGoBtn} onPress={() => setPinModal(true)} disabled={loading}><Ionicons name="key" size={20} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>{t.startTrip} (PIN)</Text></TouchableOpacity>
                          <TouchableOpacity style={styles.cancelRedBtn} onPress={() => setDriverCancelModal(true)} disabled={loading}>
                            <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 13 }}>{bn ? 'ট্রিপ বাতিল করুন' : 'Cancel Trip'}</Text>
                          </TouchableOpacity>
                        </>
                      )}

                      {activeRide.status === 'STARTED' && (
                        <SlideToComplete
                          label={bn ? 'স্লাইড করে ট্রিপ শেষ করুন >>' : 'Slide to Complete Trip >>'}
                          disabled={loading}
                          onComplete={completeRide}
                        />
                      )}

                      {/* ২য় ট্রিপ (QUEUED RIDE): নিচে স্ক্রল করে ডিটেইলস ও কল, তবে ১ম ট্রিপ ক্লোজ না হওয়া পর্যন্ত Start লক থাকবে */}
                      {queuedRide && (
                        <View style={styles.queuedCard}>
                          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                            <View style={{ backgroundColor: '#A3E635', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8 }}>
                              <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 11 }}>
                                {bn ? '▼ পরবর্তী ২য় ট্রিপ (লকড)' : '▼ NEXT QUEUED TRIP'}
                              </Text>
                            </View>
                            <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 11 }}>
                              {bn ? '১ম ট্রিপ শেষ হলে শুরু হবে' : 'Unlocks after current trip'}
                            </Text>
                          </View>
                          <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                            <View style={{ flex: 1 }}>
                              <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>
                                {queuedRide.rider_name || 'Next Rider'} • ৳{queuedRide.estimated_fare}
                              </Text>
                              <Text style={{ color: '#00D2B8', fontSize: 12, marginTop: 2 }} numberOfLines={2}>
                                Pickup: {queuedRide.pickup_address}
                              </Text>
                              <Text style={{ color: '#cbd5e1', fontSize: 12, marginTop: 2 }} numberOfLines={2}>
                                Drop: {queuedRide.drop_address}
                              </Text>
                            </View>
                            <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#A3E635', marginLeft: 8 }]} onPress={() => Linking.openURL(`tel:${queuedRide.rider_phone}`)}>
                              <Ionicons name="call" size={18} color="#0F172A" />
                            </TouchableOpacity>
                          </View>
                          <TouchableOpacity
                            style={[styles.cancelRedBtn, { marginTop: 10, paddingVertical: 8 }]}
                            onPress={() => Alert.alert(bn ? '২য় ট্রিপ বাতিল?' : 'Cancel Next Trip?', bn ? 'আপনি কি পরবর্তী ২য় ট্রিপটি বাতিল করতে চান?' : 'Cancel this queued trip?', [
                              { text: 'No', style: 'cancel' },
                              { text: 'Yes, Cancel', onPress: () => driverCancelTrip('Driver cancelled queued trip', queuedRide.id) }
                            ])}
                          >
                            <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 12 }}>{bn ? '২য় ট্রিপ বাতিল করুন' : 'Cancel Queued Trip'}</Text>
                          </TouchableOpacity>
                        </View>
                      )}
                    </View>
                  </ScrollView>
                ) : !isOnline ? (
                  <View style={{ gap: 12 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontSize: 20, fontWeight: '800', color: themeTxt }}>{t.opportunities}</Text></View>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: '#64748b' }}>{t.peakHours}</Text>
                    <TouchableOpacity style={styles.tealGoBtn} onPress={() => toggleOnline(true)}><MaterialCommunityIcons name="steering" size={22} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>{t.goOnline}</Text></TouchableOpacity>
                  </View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={styles.tealDot} /><Text style={{ fontWeight: '800', fontSize: 13, color: '#059669' }}>Online ({dp.allow_go ? 'Go ' : ''}{dp.allow_premium ? '• Premium ' : ''}{dp.allow_xl ? '• XL' : dp.vehicle_type})</Text></View>
                      <TouchableOpacity style={styles.offlineBtn} onPress={() => toggleOnline(false)}><Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 12 }}>{t.goOffline}</Text></TouchableOpacity>
                    </View>
                    <OnlineScanner title={t.scanning} sub={t.scanSub} />
                  </View>
                )}
              </View>
            </View>
          )}
        </View>
      )}

      {tab === 'EXPLORE' && (
        <ScrollView style={{ flex: 1, padding: 18, paddingTop: TOP_PAD }}>
          <Text style={[styles.h1, { color: themeTxt }]}>{t.explore}</Text>
          {quests.map((q) => (
            <View key={q.id} style={styles.oppCard}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 11, color: '#00D2B8', fontWeight: '800' }}>
                  {q.repeat_mode === 'AUTO_REFRESH' ? `🔄 Auto-Refresh every ${q.duration_days || 1} day(s)` : `📅 ${q.duration_days || 1}-Day Quest`} • 📍 {q.district_name || 'ALL'}
                </Text>
                <Text style={{ fontSize: 17, fontWeight: '800', marginTop: 3, color: '#0F172A' }}>{q.title}</Text>
                <Text style={{ fontSize: 13, color: '#059669', fontWeight: '800', marginTop: 4 }}>
                  Bonus: ৳{q.bonus_amount} • {q.completed_trips}/{q.target_trips} trips {q.is_claimed ? '✅ Claimed' : ''}
                </Text>
                {Number(q.min_trip_fare) > 0 && <Text style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>Min Trip Fare: ৳{q.min_trip_fare} to count</Text>}
                {q.cycle_end_time && <Text style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>Cycle ends: {new Date(q.cycle_end_time).toLocaleDateString()}</Text>}
              </View>
              <Ionicons name={q.is_claimed ? 'checkmark-circle' : 'trophy'} size={38} color={q.is_claimed ? '#059669' : '#f59e0b'} />
            </View>
          ))}
          {quests.length === 0 && <Text style={{ color: '#64748b' }}>No active quests right now.</Text>}
        </ScrollView>
      )}

      {tab === 'EARNINGS' && (
        <ScrollView style={{ flex: 1, padding: 18, paddingTop: TOP_PAD }}>
          <Text style={[styles.h1, { color: themeTxt }]}>{t.earnings}</Text>
          <Text style={{ fontSize: 13, color: '#64748b' }}>{t.totalEarnings}</Text>
          <Text style={{ fontSize: 38, fontWeight: '900', color: '#00D2B8', marginVertical: 4 }}>{wallet.total_earned}৳</Text>
          <View style={styles.earnStats}>
            <View style={styles.earnRow}><Text style={{ color: '#475569' }}>{bn ? 'আজকের আয়' : "Today's Earning"}</Text><Text style={{ fontWeight: '800', color: '#059669' }}>{wallet.today_earned || 0}৳</Text></View>
            <View style={styles.earnRow}><Text style={{ color: '#475569' }}>{t.trips}</Text><Text style={{ fontWeight: '800' }}>{txns.length}</Text></View>
            <View style={styles.earnRow}><Text style={{ color: '#475569' }}>{t.totalWithdrawn}</Text><Text style={{ fontWeight: '800' }}>{wallet.total_withdrawn}৳</Text></View>
          </View>
          <TouchableOpacity style={styles.grayPill} onPress={() => setMenuScreen('EARNINGS_DETAIL')}><Ionicons name="bar-chart" size={16} color="#0F172A" /><Text style={{ fontWeight: '800' }}>{t.viewDetails}</Text></TouchableOpacity>
          <View style={styles.walletDarkCard}>
            <Text style={{ color: '#00D2B8', fontSize: 13, fontWeight: '700' }}>{t.walletBal}</Text>
            <Text style={{ fontSize: 34, fontWeight: '900', color: Number(wallet.balance) < 0 ? '#fb7185' : '#A3E635', marginVertical: 4 }}>{wallet.balance}৳</Text>
            <TouchableOpacity style={[styles.grayPill, { backgroundColor: Number(wallet.balance) < 0 ? '#e11d48' : '#00D2B8' }]} onPress={() => setMenuScreen(Number(wallet.balance) < 0 ? 'PAY_DUE' : 'WALLET')}>
              <Ionicons name="flash" size={16} color={Number(wallet.balance) < 0 ? '#fff' : '#0F172A'} />
              <Text style={{ fontWeight: '900', color: Number(wallet.balance) < 0 ? '#fff' : '#0F172A' }}>{Number(wallet.balance) < 0 ? t.payDueNow : t.cashOut}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {tab === 'INBOX' && (
        <ScrollView style={{ flex: 1, padding: 18, paddingTop: TOP_PAD }}>
          <Text style={[styles.h1, { color: themeTxt }]}>{t.inbox}</Text>
          <TouchableOpacity style={styles.inboxRow} onPress={() => setSsModal('SUPPORT')}>
            <View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15, color: '#00D2B8' }}>Contact Zoddir Support</Text><Text style={{ fontSize: 12, color: '#64748b' }}>Chat, send voice, files or call Admin</Text></View>
            <Ionicons name="chevron-forward" size={20} color="#00D2B8" />
          </TouchableOpacity>
          <TouchableOpacity style={styles.inboxRow} onPress={() => setMenuScreen('DOCUMENTS')}>
            <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 15 }}>{isVerified ? 'Account Verified' : t.docsPending}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{isVerified ? 'Ready for Zoddir rides' : t.uploadDocsHint}</Text></View>
            <Ionicons name={isVerified ? 'checkmark-circle' : 'alert-circle'} size={22} color={isVerified ? '#00D2B8' : '#f59e0b'} />
          </TouchableOpacity>
          {txns.slice(0, 8).map((tx) => <View key={tx.id} style={styles.inboxRow}><View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 14 }}>{tx.description}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{tx.amount}৳ • Bal: {tx.balance_after}৳</Text></View></View>)}
        </ScrollView>
      )}

      {tab === 'MENU' && (
        <ScrollView style={{ flex: 1, padding: 20, paddingTop: TOP_PAD }}>
          <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 24 }} onPress={() => setMenuScreen('PROFILE')}>
            {user.avatar_url ? <Image source={{ uri: user.avatar_url }} style={{ width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: '#00D2B8' }} /> : <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' }}><Ionicons name="person" size={28} color="#00D2B8" /></View>}
            <View><Text style={{ fontSize: 22, fontWeight: '800', color: themeTxt }}>{user.name}</Text><Text style={{ fontSize: 12, color: '#00D2B8', fontWeight: '800' }}>{dp.vehicle_type} • ★ {dp.rating || '5.00'}</Text></View>
          </TouchableOpacity>
          {[
            { lbl: t.referEarn, fn: () => setMenuScreen('REFER') },
            { lbl: 'Floating Bubble Permission', fn: () => FloatingBubble?.requestOverlayPermission?.() },
            { lbl: 'Safety Hub (999 & Audio)', fn: () => setSsModal('SAFETY') },
            { lbl: 'Contact Support', fn: () => setSsModal('SUPPORT') },
            { lbl: bn ? 'ওয়ালেট, bKash/Nagad ও বাংলা QR' : 'Wallet, bKash/Nagad & Bangla QR', fn: () => setMenuScreen('WALLET') },
            { lbl: t.account, fn: () => setMenuScreen('ACCOUNT') },
            { lbl: t.settings, fn: () => setMenuScreen('SETTINGS') }
          ].map((m) => (
            <TouchableOpacity key={m.lbl} style={{ paddingVertical: 14 }} onPress={m.fn}><Text style={{ fontSize: 20, fontWeight: '800', color: themeTxt }}>{m.lbl}</Text></TouchableOpacity>
          ))}
        </ScrollView>
      )}

      <View style={[styles.navBar, { backgroundColor: '#0F172A', paddingBottom: BOT_PAD }]}>
        {[
          { k: 'HOME', lbl: t.home, icon: 'home' },
          { k: 'EXPLORE', lbl: t.explore, icon: 'compass', fn: loadQuests },
          { k: 'EARNINGS', lbl: t.earnings, icon: 'cash', fn: loadWallet },
          { k: 'INBOX', lbl: t.inbox, icon: 'mail', badge: !isVerified ? 1 : txns.length },
          { k: 'MENU', lbl: t.menu, icon: 'menu' }
        ].map((item) => {
          const active = tab === item.k;
          return (
            <TouchableOpacity key={item.k} style={styles.navItem} onPress={() => { setTab(item.k); if (item.fn) item.fn(); }}>
              <View><Ionicons name={active ? item.icon : `${item.icon}-outline`} size={22} color={active ? '#00D2B8' : '#94a3b8'} />{item.badge > 0 && <View style={styles.navBadge}><Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900' }}>{item.badge}</Text></View>}</View>
              <Text style={{ fontSize: 10, fontWeight: active ? '800' : '600', color: active ? '#00D2B8' : '#94a3b8', marginTop: 2 }}>{item.lbl}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Modal visible={driverCancelModal} transparent animationType="slide" onRequestClose={() => setDriverCancelModal(false)}>
        <View style={styles.modalBg}>
          <View style={styles.receiptCard}>
            <Text style={{ fontSize: 19, fontWeight: '900', color: '#0F172A', marginBottom: 10 }}>
              {bn ? 'কেন ট্রিপ বাতিল করতে চান?' : 'Why cancel this trip?'}
            </Text>
            {['Rider not responding', 'Too far / Heavy traffic', 'Vehicle problem', 'Other'].map((r) => (
              <TouchableOpacity key={r} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: '#f1f5f9' }} onPress={() => driverCancelTrip(r)}>
                <Text style={{ fontSize: 15, fontWeight: '700', color: '#e11d48' }}>{r}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={[styles.navyBtn, { marginTop: 12 }]} onPress={() => setDriverCancelModal(false)}>
              <Text style={styles.navyBtnTxt}>{bn ? 'ট্রিপ চালিয়ে যান' : 'Keep Trip'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={pinModal} transparent animationType="slide">
        <View style={styles.modalBg}>
          <View style={styles.receiptCard}>
            <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A', textAlign: 'center' }}>{t.enterPinTitle}</Text>
            <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 4, marginBottom: 14 }}>{t.enterPinSub}</Text>
            <TextInput style={[styles.input, { textAlign: 'center', fontSize: 26, fontWeight: '900', letterSpacing: 10 }]} placeholder="••••" maxLength={4} keyboardType="number-pad" value={riderPinInput} onChangeText={setRiderPinInput} />
            <TouchableOpacity style={styles.navyBtn} onPress={verifyPinAndStart} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{t.verifyStartBtn}</Text>}</TouchableOpacity>
            <TouchableOpacity style={{ padding: 12, alignItems: 'center' }} onPress={() => setPinModal(false)}><Text style={{ fontWeight: '700' }}>Cancel</Text></TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={!!pendingPayRide} transparent animationType="slide" onRequestClose={() => {}}>
        <View style={styles.modalBg}>
          <View style={styles.receiptCard}>
            <View style={{ alignItems: 'center', gap: 8 }}>
              <PaymentLogo method={pendingPayRide?.payment_method} size={52} />
              <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A', textAlign: 'center' }}>Confirm Digital Payment</Text>
              <Text style={{ fontSize: 34, fontWeight: '900', color: '#00D2B8' }}>BDT {pendingPayRide?.final_fare}</Text>
              <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center' }}>Rider is paying ৳{pendingPayRide?.final_fare} via {pendingPayRide?.payment_method}. Tap below once received!</Text>
            </View>
            <TouchableOpacity style={[styles.tealGoBtn, { marginTop: 18 }]} onPress={confirmDigitalPaymentReceived} disabled={loading}>
              {loading ? <ActivityIndicator color="#0F172A" /> : <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 15 }}>Confirm Payment Received</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={!!tripReceipt} transparent animationType="fade">
        <View style={styles.modalBg}>
          <View style={[styles.receiptCard, { maxHeight: '90%' }]}>
            <ScrollView showsVerticalScrollIndicator={false}>
              <View style={{ alignItems: 'center', marginBottom: 10 }}>
                <View style={styles.receiptBadge}><Ionicons name="checkmark-done" size={32} color="#0F172A" /></View>
                <Text style={{ fontSize: 22, fontWeight: '900', color: '#0F172A', marginTop: 6 }}>{t.tripDone}</Text>
                <Text style={{ fontSize: 32, fontWeight: '900', color: '#00D2B8', marginTop: 2 }}>+৳{tripReceipt?.driver_earning}</Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>{t.netEarning} ({tripReceipt?.payment_method})</Text>
              </View>

              <View style={styles.breakdownCard}>
                <Text style={{ fontWeight: '800', fontSize: 13, color: '#0F172A', marginBottom: 6 }}>Trip Breakdown</Text>
                <View style={styles.receiptRow}><Text style={styles.recLbl}>Base Fare</Text><Text style={styles.recVal}>৳{fb.base_fare || 0}</Text></View>
                <View style={styles.receiptRow}><Text style={styles.recLbl}>Distance ({tripReceipt?.actual_distance_km || 0} km)</Text><Text style={styles.recVal}>৳{fb.distance_charge || 0}</Text></View>
                <View style={styles.receiptRow}>
                  <Text style={styles.recLbl}>Trip Duration ({tripReceipt?.actual_duration_min || 0} min @ ৳{fb.per_min_rate || 0}/m)</Text>
                  <Text style={[styles.recVal, { color: '#00D2B8' }]}>+৳{fb.duration_charge || 0}</Text>
                </View>
                {Number(tripReceipt?.waiting_charge) > 0 && (
                  <View style={styles.receiptRow}>
                    <Text style={styles.recLbl}>Waiting Fee ({tripReceipt.waiting_minutes}m)</Text>
                    <Text style={[styles.recVal, { color: '#ea580c' }]}>+৳{tripReceipt.waiting_charge}</Text>
                  </View>
                )}
                {Number(fb.surge_multiplier) > 1 && (
                  <View style={styles.receiptRow}><Text style={styles.recLbl}>Surge Multiplier</Text><Text style={[styles.recVal, { color: '#ea580c' }]}>{fb.surge_multiplier}x</Text></View>
                )}
                <View style={[styles.receiptRow, { borderTopWidth: 1, borderColor: '#e2e8f0', marginTop: 4, paddingTop: 4 }]}>
                  <Text style={{ fontWeight: '800', color: '#0F172A' }}>Total Fare</Text><Text style={{ fontWeight: '900', color: '#0F172A' }}>৳{tripReceipt?.final_fare}</Text>
                </View>
                <View style={styles.receiptRow}><Text style={styles.recLbl}>Zoddir Commission</Text><Text style={[styles.recVal, { color: '#e11d48' }]}>-৳{tripReceipt?.platform_commission}</Text></View>
              </View>

              <TouchableOpacity style={[styles.navyBtn, { marginTop: 10, marginBottom: 4 }]} onPress={() => setTripReceipt(null)}><Text style={styles.navyBtnTxt}>{t.ok}</Text></TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

      <DriverMenus
        screen={menuScreen} setScreen={setMenuScreen} onClose={() => setMenuScreen(null)}
        user={user} token={token} API={API} onRefreshUser={() => refreshProfile()}
        onLogout={clearSession}
        wallet={wallet} txns={txns} withdraws={withdraws} duePayments={duePayments} onReloadWallet={loadWallet}
        lang={lang} setLang={setLang} nightMode={nightMode} setNightMode={setNightMode}
        recordOnTrip={recordOnTrip} setRecordOnTrip={setRecordOnTrip}
        onOpenSafety={() => setSsModal('SAFETY')} onOpenSupport={() => setSsModal('SUPPORT')}
      />
      <SupportAndSafetyModal visible={!!ssModal} mode={ssModal} onClose={() => setSsModal(null)} token={token} API={API} lang={lang} recordOnTrip={recordOnTrip} setRecordOnTrip={setRecordOnTrip} savedTripAudioUri={savedTripAudioUri} />
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <DriverMainApp />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  authWrap: { flex: 1, backgroundColor: '#fff' },
  authBanner: { height: 210, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center', borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  input: { backgroundColor: '#f1f5f9', padding: 14, borderRadius: 12, marginBottom: 12, fontSize: 15 },
  phoneRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  flagBox: { backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12 },
  vChip: { flex: 1, backgroundColor: '#f1f5f9', padding: 12, borderRadius: 10, alignItems: 'center' },
  navyBtn: { backgroundColor: '#0F172A', padding: 15, borderRadius: 14, alignItems: 'center', marginTop: 6 },
  navyBtnTxt: { color: '#00D2B8', fontWeight: '800', fontSize: 15 },
  roundIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 6 },
  alertBox: { backgroundColor: '#fef2f2', padding: 16, borderRadius: 18, marginTop: 14, borderWidth: 1, borderColor: '#fecaca' },
  actionRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12 },
  grayPill: { flexDirection: 'row', gap: 6, backgroundColor: '#f1f5f9', paddingVertical: 13, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  mapFloating: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  earnBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 22, borderWidth: 1.5, borderColor: '#00D2B8', elevation: 6 },
  dueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fb7185' },
  peakFloating: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'center', backgroundColor: '#A3E635', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, elevation: 6, zIndex: 10 },
  homeSheet: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 14, borderTopLeftRadius: 26, borderTopRightRadius: 26, elevation: 20 },
  tealGoBtn: { flexDirection: 'row', gap: 8, backgroundColor: '#00D2B8', paddingVertical: 15, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  cancelRedBtn: { backgroundColor: '#ffe4e6', paddingVertical: 11, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#fecdd3' },
  sliderTrack: { height: 58, backgroundColor: '#ffe4e6', borderRadius: 30, borderWidth: 2, borderColor: '#e11d48', justifyContent: 'center', overflow: 'hidden', padding: 4 },
  sliderLabel: { textAlign: 'center', color: '#be123c', fontWeight: '900', fontSize: 14, paddingLeft: 28 },
  sliderThumb: { position: 'absolute', left: 4, width: 50, height: 50, borderRadius: 25, backgroundColor: '#e11d48', alignItems: 'center', justifyContent: 'center', elevation: 5 },
  offlineBtn: { backgroundColor: '#ffe4e6', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 14 },
  queuedCard: { backgroundColor: '#0F172A', padding: 14, borderRadius: 18, borderWidth: 1.5, borderColor: '#A3E635', marginTop: 4 },
  offerCard: { backgroundColor: '#0F172A', padding: 16, borderRadius: 22, borderWidth: 2, borderColor: '#00D2B8', elevation: 14 },
  offerTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  offerSvcPill: { backgroundColor: '#A3E635', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  offerExcPill: { backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  offerCloseBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  offerFare: { color: '#FFFFFF', fontSize: 30, fontWeight: '900', letterSpacing: -0.5, marginVertical: 2 },
  offerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  offerRouteBox: { backgroundColor: '#1E293B', padding: 12, borderRadius: 14, marginTop: 10, marginBottom: 10 },
  offerAcceptBtn: { backgroundColor: '#A3E635', paddingVertical: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#00D2B8', elevation: 4 },
  scanCard: { backgroundColor: '#0F172A', padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#00D2B8' },
  scanRing: { position: 'absolute', width: 38, height: 38, borderRadius: 19, backgroundColor: '#00D2B8' },
  scanCore: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  sweepTrack: { height: 4, backgroundColor: '#1e293b', borderRadius: 4, overflow: 'hidden', marginTop: 10 },
  sweepBar: { width: 110, height: 4, backgroundColor: '#00D2B8', borderRadius: 4 },
  stepRow: { flexDirection: 'row', gap: 6 },
  stepPill: { flex: 1, backgroundColor: '#f1f5f9', paddingVertical: 6, borderRadius: 10, alignItems: 'center' },
  liveTimerBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  waitTimerBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: '#A3E635' },
  riderStrip: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  routeIconRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  dotTeal: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#00D2B8' },
  sqNavy: { width: 9, height: 9, backgroundColor: '#0F172A' },
  stopBadgeSmall: { width: 16, height: 16, borderRadius: 4, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  h1: { fontSize: 30, fontWeight: '800', marginBottom: 10 },
  oppCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 18, borderRadius: 18, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 12 },
  earnStats: { marginTop: 10, borderTopWidth: 1, borderColor: '#f1f5f9' },
  earnRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  walletDarkCard: { backgroundColor: '#0F172A', padding: 18, borderRadius: 18, marginVertical: 16, borderWidth: 1, borderColor: '#00D2B8' },
  inboxRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  tealDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#00D2B8' },
  navBar: { flexDirection: 'row', paddingTop: 9, borderTopWidth: 1, borderColor: '#1e293b' },
  navItem: { flex: 1, alignItems: 'center' },
  navBadge: { position: 'absolute', top: -4, right: -8, backgroundColor: '#A3E635', width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.7)', justifyContent: 'center', padding: 20 },
  receiptCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18 },
  receiptBadge: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  breakdownCard: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginVertical: 6 },
  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 },
  recLbl: { fontSize: 12, color: '#475569' },
  recVal: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  customToast: { position: 'absolute', left: 18, right: 18, zIndex: 99, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0F172A', padding: 12, borderRadius: 18, elevation: 12, borderWidth: 1.5, borderColor: '#00D2B8' },
  toastIconCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' }
});