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
import DriverMenus, { getFullVehicleName } from './DriverMenus';
import SupportAndSafetyModal from './SupportAndSafetyModal';
import SplashScreen from './SplashScreen';
import ZoddirLogo from './ZoddirLogo';
import { PaymentLogo } from './BrandIcons';
import { STRINGS } from './i18n';
import RideCommModal from './RideCommModal';

function getGoogleSignin() {
  try {
    const { TurboModuleRegistry } = require('react-native');
    if (!TurboModuleRegistry.get('RNGoogleSignin')) return null;
    return require('@react-native-google-signin/google-signin').GoogleSignin;
  } catch { return null; }
}

const API = 'https://uber-bd-platform.onrender.com';
const AUTH_KEY = 'zoddir_driver_auth_v2';
const AUTH_TOKEN_KEY = 'zoddir_driver_token_v2';
const BG_LOC_TASK = 'ZODDIR_DRIVER_BG_LOC';
const FloatingBubble = Platform.OS === 'android' ? NativeModules.FloatingBubbleModule : null;

const bgBridge = { token: '', isOnline: false, activeRide: null, queuedRide: null, appState: 'active', loc: { lat: 23.8103, lng: 90.4125 } };

function showOverlayOfferNow(offer) {
  if (!offer || !FloatingBubble?.showRideOffer) return;
  const dur = offer.is_bidding ? 45 : 10;
  const km = calcKm(bgBridge.loc.lat, bgBridge.loc.lng, Number(offer.pickup_lat), Number(offer.pickup_lng));
  const awayTxt = `${Math.max(1, Math.round(km * 3))} min (${km.toFixed(1)} km) away`;
  FloatingBubble.showRideOffer(
    String(offer.id), String(offer.estimated_fare), getFullVehicleName(offer.vehicle_type),
    `${offer.rider_name || 'Rider'} • ${offer.payment_method}${offer.is_destination_match ? ' • Dest Match' : ''}`,
    offer.is_bidding ? 'Bidding Request' : (offer.surge_multiplier > 1 ? `Surge ${offer.surge_multiplier}x` : (offer.is_destination_match ? 'Destination Recommended' : '')),
    `${awayTxt} • ${offer.pickup_address}`, String(offer.drop_address || ''), dur
  );
}

try {
  TaskManager.defineTask(BG_LOC_TASK, async ({ data, error }) => {
    if (error || !data) return;
    const loc = data?.locations?.[0]?.coords;
    if (loc) bgBridge.loc = { lat: loc.latitude, lng: loc.longitude };
    if (bgBridge.appState !== 'active' && bgBridge.isOnline && bgBridge.token && (!bgBridge.activeRide || (bgBridge.activeRide.status === 'STARTED' && !bgBridge.queuedRide))) {
      try {
        const res = await axios.get(`${API}/api/rides/available?lat=${bgBridge.loc.lat}&lng=${bgBridge.loc.lng}`, { headers: { Authorization: `Bearer ${bgBridge.token}` }, timeout: 3000 });
        if (res.data?.rides?.length) {
            const r0 = res.data.rides[0];
            if (bgBridge.lastBgOfferId !== r0.id) {
              bgBridge.lastBgOfferId = r0.id;
              if (bgBridge.triggerBgAlert) bgBridge.triggerBgAlert(r0);
              else {
                showOverlayOfferNow(r0);
                try { Vibration.vibrate([0, 600, 350, 600]); } catch {}
                Notifications.scheduleNotificationAsync({ content: { title: 'New Ride Request!', body: `${r0.pickup_address} -> ${r0.drop_address}`, sound: 'default' }, trigger: null }).catch(()=>{});
              }
            }
          }
      } catch {}
    }
  });
} catch {}

const COUNTRIES = [
  { name: 'Bangladesh', code: '+880', flag: '🇧🇩' }, { name: 'India', code: '+91', flag: '🇮🇳' },
  { name: 'Saudi Arabia', code: '+966', flag: '🇸🇦' }, { name: 'UAE', code: '+971', flag: '🇦🇪' },
  { name: 'Malaysia', code: '+60', flag: '🇲🇾' }, { name: 'Singapore', code: '+65', flag: '🇸🇬' },
  { name: 'United Kingdom', code: '+44', flag: '🇬🇧' }, { name: 'United States', code: '+1', flag: '🇺🇸' }
];

const VEHICLE_CHOICES = [
  { key: 'BIKE', label: 'Zoddir Moto (Bike)', group: 'Ride-Sharing' },
  { key: 'CNG', label: 'Zoddir Auto (CNG)', group: 'Ride-Sharing' },
  { key: 'CAR', label: 'Zoddir Go / Premium Sedan', group: 'Ride-Sharing' },
  { key: 'XL', label: 'Noah / HiAce (XL)', group: 'Ride-Sharing' },
  { key: 'AMB_NON_AC', label: 'Basic / Non-AC Ambulance', group: 'Emergency Ambulance' },
  { key: 'AMB_AC', label: 'AC Ambulance', group: 'Emergency Ambulance' },
  { key: 'AMB_ICU', label: 'ICU Life Support Ambulance', group: 'Emergency Ambulance' },
  { key: 'AMB_NICU', label: 'NICU / CCU Ambulance', group: 'Emergency Ambulance' },
  { key: 'AMB_FREEZING', label: 'Freezing / Mortuary Van', group: 'Emergency Ambulance' },
  { key: 'AMB_VIP', label: 'VIP / Air Transfer Ambulance', group: 'Emergency Ambulance' },
  { key: 'TRK_MINI_OPEN', label: 'Mini Pickup 7ft (1 Ton Open)', group: 'Truck & Cargo' },
  { key: 'TRK_MINI_COV', label: 'Mini Covered 7ft (1 Ton)', group: 'Truck & Cargo' },
  { key: 'TRK_MED_OPEN', label: 'Medium Pickup 9-12ft (2 Ton)', group: 'Truck & Cargo' },
  { key: 'TRK_COV_MED', label: 'Covered Van 12-16ft (5 Ton)', group: 'Truck & Cargo' },
  { key: 'TRK_COV_HVY', label: 'Heavy Covered 16-23ft (10 Ton)', group: 'Truck & Cargo' },
  { key: 'TRK_OPEN_5T', label: 'Open Truck 14-16ft (5 Ton)', group: 'Truck & Cargo' },
  { key: 'TRK_OPEN_15T', label: 'Heavy Open 18-23ft (15 Ton)', group: 'Truck & Cargo' },
  { key: 'TRK_FREEZER', label: 'Freezer / Refrigerated Van', group: 'Truck & Cargo' },
  { key: 'TRK_DUMP', label: 'Dump / Drum Truck (Bid + Direct)', group: 'Truck & Cargo' }
];

const POPULAR_DESTS = [
  { name: 'Banani 11 Bridge', subtitle: 'Banani, Dhaka', lat: 23.7937, lng: 90.4066 },
  { name: 'Mirpur 10 Metro Station', subtitle: 'Mirpur, Dhaka', lat: 23.8069, lng: 90.3687 },
  { name: 'Mirpur 12 Pallabi', subtitle: 'Pallabi, Dhaka', lat: 23.8286, lng: 90.3642 },
  { name: 'Mohammadpur Ring Road', subtitle: 'Mohammadpur, Dhaka', lat: 23.7658, lng: 90.3587 },
  { name: 'Uttara House Building', subtitle: 'Uttara, Dhaka', lat: 23.8744, lng: 90.4002 },
  { name: 'Hazrat Shahjalal Airport', subtitle: 'Airport Road, Dhaka', lat: 23.8433, lng: 90.3978 },
  { name: 'Shyamoli Square', subtitle: 'Shyamoli, Dhaka', lat: 23.7751, lng: 90.3654 },
  { name: 'Gulshan 2 Circle', subtitle: 'Gulshan, Dhaka', lat: 23.7946, lng: 90.4143 }
];

function stripHeavyUserForStorage(usr) {
  if (!usr) return null;
  const dp = usr.driverProfile ? { ...usr.driverProfile, docs_json: undefined, qr_photo: undefined } : null;
  return { id: usr.id, name: usr.name, phone: usr.phone, email: usr.email, role: usr.role, is_active: usr.is_active, bkash_number: usr.bkash_number, nagad_number: usr.nagad_number, avatar_url: (usr.avatar_url && usr.avatar_url.length < 1500) ? usr.avatar_url : null, driverProfile: dp };
}

function calcKm(lat1, lon1, lat2, lon2) {
  const R = 6371, dLat = ((lat2 - lat1) * Math.PI) / 180, dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function getClosestRoutePoint(lat, lng, coords) {
  if (!coords || coords.length < 2) return { idx: 0, distKm: 999 };
  let minKm = 999, bestIdx = 0;
  for (let i = 0; i < coords.length; i++) { const d = calcKm(lat, lng, coords[i][0], coords[i][1]); if (d < minKm) { minKm = d; bestIdx = i; } }
  return { idx: bestIdx, distKm: minKm };
}

function formatOfferAway(ride, dLoc) {
  if (!ride || !dLoc) return 'Nearby pickup';
  const km = calcKm(dLoc.lat, dLoc.lng, Number(ride.pickup_lat), Number(ride.pickup_lng));
  return `${Math.max(1, Math.round(km * 3))} min (${km.toFixed(1)} km) away`;
}

try { Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: true }) }); } catch {}

function OnlineScanner({ title, sub }) {
  const pulse = useRef(new Animated.Value(0)).current, sweep = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1600, useNativeDriver: true })).start(); Animated.loop(Animated.timing(sweep, { toValue: 1, duration: 1400, useNativeDriver: true })).start(); }, []);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.8, 2.1] }), opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.75, 0] }), sweepX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-120, 260] });
  return (
    <View style={styles.scanCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><View style={{ width: 46, height: 46, alignItems: 'center', justifyContent: 'center' }}><Animated.View style={[styles.scanRing, { transform: [{ scale }], opacity }]} /><View style={styles.scanCore}><MaterialCommunityIcons name="radar" size={20} color="#0F172A" /></View></View><View style={{ flex: 1 }}><Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 15 }}>{title}</Text><Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 2 }}>{sub}</Text></View></View>
      <View style={styles.sweepTrack}><Animated.View style={[styles.sweepBar, { transform: [{ translateX: sweepX }] }]} /></View>
    </View>
  );
}

function SlideToComplete({ label, onComplete }) {
  const panX = useRef(new Animated.Value(0)).current;
  const maxSlideRef = useRef(220);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  busyRef.current = busy;

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => !busyRef.current,
      onMoveShouldSetPanResponder: (_, g) => !busyRef.current && Math.abs(g.dx) > 6,
      onPanResponderMove: (_, g) => {
        if (busyRef.current) return;
        panX.setValue(Math.max(0, Math.min(maxSlideRef.current, g.dx)));
      },
      onPanResponderRelease: (_, g) => {
        if (busyRef.current) return;
        if (g.dx >= maxSlideRef.current * 0.70) {
          setBusy(true);
          Animated.timing(panX, { toValue: maxSlideRef.current, duration: 120, useNativeDriver: false }).start(async () => {
            try { if (onComplete) await onComplete(); }
            finally { Animated.spring(panX, { toValue: 0, useNativeDriver: false }).start(() => setBusy(false)); }
          });
          setTimeout(() => { Animated.spring(panX, { toValue: 0, useNativeDriver: false }).start(() => setBusy(false)); }, 6000);
        } else {
          Animated.spring(panX, { toValue: 0, friction: 6, useNativeDriver: false }).start();
        }
      },
      onPanResponderTerminate: () => { Animated.spring(panX, { toValue: 0, useNativeDriver: false }).start(); }
    })
  ).current;

  const fillWidth = panX.interpolate({
    inputRange: [0, 220],
    outputRange: [54, 274],
    extrapolate: 'clamp'
  });

  return (
    <View
      style={{
        height: 56, borderRadius: 28, backgroundColor: '#0B0F17',
        borderWidth: 1.5, borderColor: '#1E293B',
        justifyContent: 'center', paddingHorizontal: 3, position: 'relative', overflow: 'hidden'
      }}
      onLayout={(e) => { maxSlideRef.current = Math.max(120, e.nativeEvent.layout.width - 56); }}
    >
      {/* Dynamic Animated Green Fill Behind Thumb */}
      <Animated.View
        style={{
          position: 'absolute', left: 0, top: 0, bottom: 0,
          width: fillWidth, backgroundColor: '#10B981', borderRadius: 28, opacity: 0.88
        }}
      />
      <View style={{ position: 'absolute', left: 0, right: 0, alignItems: 'center' }}>
        <Text style={{ color: busy ? '#FFFFFF' : '#E2E8F0', fontWeight: '900', fontSize: 14, letterSpacing: 0.5 }}>
          {busy ? 'Completing Trip...' : label}
        </Text>
      </View>
      <Animated.View
        {...panResponder.panHandlers}
        style={{
          width: 50, height: 50, borderRadius: 25, backgroundColor: busy ? '#059669' : '#E11D48',
          alignItems: 'center', justifyContent: 'center', elevation: 6,
          shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 6,
          transform: [{ translateX: panX }]
        }}
      >
        {busy ? <ActivityIndicator size="small" color="#FFFFFF" /> : <Ionicons name="chevron-forward" size={26} color="#FFFFFF" />}
      </Animated.View>
    </View>
  );
}

function DriverMainApp() {
  const insets = useSafeAreaInsets();
  const TOP_PAD = Math.max(insets.top + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 8 : 48);
  const BOT_PAD = Math.max(insets.bottom, 8);

  const [showSplash, setShowSplash] = useState(true); const [authLoaded, setAuthLoaded] = useState(false);
  const [lang, setLang] = useState('en'); const t = STRINGS[lang], bn = lang === 'bn';

  const [user, setUser] = useState(null); const [token, setToken] = useState('');
  const [isRegister, setIsRegister] = useState(false); const [country, setCountry] = useState(COUNTRIES[0]);
  const [countryModal, setCountryModal] = useState(false); const [vehDropOpen, setVehDropOpen] = useState(false);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState('');
  const [password, setPassword] = useState(''); const [regVehicle, setRegVehicle] = useState('BIKE');
  const [regPlate, setRegPlate] = useState(''); const [regReferral, setRegReferral] = useState('');
  const [multiVehicles, setMultiVehicles] = useState([]); const [gMultiVehicles, setGMultiVehicles] = useState([]);
  const [gExistingVehicles, setGExistingVehicles] = useState([]); const [loading, setLoading] = useState(false);

  const [gFinishModal, setGFinishModal] = useState(false); const [gIdToken, setGIdToken] = useState('');
  const [gName, setGName] = useState(''); const [gEmail, setGEmail] = useState(''); const [gPhone, setGPhone] = useState(''); const [gVehicle, setGVehicle] = useState('BIKE');
  const [gPlate, setGPlate] = useState(''); const [gVehDropOpen, setGVehDropOpen] = useState(false);
  const [toast, setToast] = useState(null);
  const showToast = (title, msg, iconName = 'checkmark-circle') => { setToast({ title, msg, iconName }); setTimeout(() => setToast(null), 4000); };

  const [forgotOpen, setForgotOpen] = useState(false); const [fEmail, setFEmail] = useState('');const [fMode, setFMode] = useState('WA'); const [fPhone, setFPhone] = useState('');
  const [fCode, setFCode] = useState(''); const [fNewPass, setFNewPass] = useState(''); const [fSent, setFSent] = useState(false);

  const [tab, setTab] = useState('HOME'); const [menuScreen, setMenuScreen] = useState(null);
  const [ssModal, setSsModal] = useState(null); const [nightMode, setNightMode] = useState(false);
  const [recordOnTrip, setRecordOnTrip] = useState(false); const [isTripRecording, setIsTripRecording] = useState(false);
  const [savedTripAudioUri, setSavedTripAudioUri] = useState(null);
  const tripRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const ringPlayer = useAudioPlayer({ uri: `${API}/api/ringtone.wav` });

  const [isOnline, setIsOnline] = useState(false);
  const [driverLoc, setDriverLoc] = useState({ lat: 23.8103, lng: 90.4125, accuracy: 10 });
  const driverLocRef = useRef({ lat: 23.8103, lng: 90.4125, accuracy: 10 });
  const [recenterCount, setRecenterCount] = useState(0);
  const [availableRides, setAvailableRides] = useState([]); const [skippedIds, setSkippedIds] = useState([]);
  const [offerSec, setOfferSec] = useState(10); const [bidAmount, setBidAmount] = useState(''); const [bidNote, setBidNote] = useState('');
  const [proposeAmt, setProposeAmt] = useState('');
  const [activeRide, setActiveRide] = useState(null); const [queuedRide, setQueuedRide] = useState(null);
  const [commModal, setCommModal] = useState({ visible: false, mode: 'CHAT' });
  const [commSocket, setCommSocket] = useState(null);
  const activeRideRef = useRef(null); const queuedRideRef = useRef(null); const isOnlineRef = useRef(false);
  const tokenRef = useRef(''); const appStateRef = useRef(AppState.currentState);
  const currentOfferRef = useRef(null);

  const [routeCoords, setRouteCoords] = useState([]); const routeCoordsRef = useRef([]);
  const lastRouteFetchRef = useRef({ key: '', lat: 0, lng: 0, time: 0 }); const lastPollHashRef = useRef('');
  const [tripSec, setTripSec] = useState(0); const [waitSec, setWaitSec] = useState(0);
  const [pendingPayRide, setPendingPayRide] = useState(null); const [tripReceipt, setTripReceipt] = useState(null);
  const [driverCancelModal, setDriverCancelModal] = useState(false);
  const [destModal, setDestModal] = useState(false); const [destQuery, setDestQuery] = useState('');
  const [destResults, setDestResults] = useState([]); const [destSearching, setDestSearching] = useState(false);
  const [selectedDest, setSelectedDest] = useState(null); const [destConfirmPopup, setDestConfirmPopup] = useState('');
  const [destRemoveModal, setDestRemoveModal] = useState(false); const destTimerRef = useRef(null);
  const [surgeZones, setSurgeZones] = useState([]); const [peakHour, setPeakHour] = useState(null);
  const [pubSettings, setPubSettings] = useState({}); const [pinModal, setPinModal] = useState(false); const [riderPinInput, setRiderPinInput] = useState('');
  const [wallet, setWallet] = useState({ balance: 0, total_earned: 0, today_earned: 0, total_withdrawn: 0 });
  const [txns, setTxns] = useState([]); const [withdraws, setWithdraws] = useState([]); const [duePayments, setDuePayments] = useState([]); const [quests, setQuests] = useState([]);

  const notifiedIds = useRef(new Set());
  const canReceiveQueueOffer = activeRide?.status === 'STARTED' && !queuedRide;
  const visibleOffers = (activeRide && !canReceiveQueueOffer) ? [] : availableRides.filter((r) => !skippedIds.includes(r.id) && r.id !== activeRide?.id && r.id !== queuedRide?.id);
  const currentOffer = visibleOffers[0] || null;
  const activeStops = Array.isArray(activeRide?.meta_json?.stops) ? activeRide.meta_json.stops : [];
  const offerStops = Array.isArray(currentOffer?.meta_json?.stops) ? currentOffer.meta_json.stops : [];
  useEffect(() => { activeRideRef.current = activeRide; bgBridge.activeRide = activeRide; }, [activeRide]);
  useEffect(() => { queuedRideRef.current = queuedRide; bgBridge.queuedRide = queuedRide; }, [queuedRide]);
  useEffect(() => { isOnlineRef.current = isOnline; bgBridge.isOnline = isOnline; }, [isOnline]);
  useEffect(() => { tokenRef.current = token; bgBridge.token = token; }, [token]);
  useEffect(() => { routeCoordsRef.current = routeCoords; }, [routeCoords]);
  useEffect(() => { currentOfferRef.current = currentOffer; }, [currentOffer?.id]);

  const saveSession = async (tkn, usr) => {
    try { await AsyncStorage.setItem(AUTH_TOKEN_KEY, String(tkn || '')); await AsyncStorage.setItem(AUTH_KEY, JSON.stringify({ token: tkn, user: stripHeavyUserForStorage(usr) })); } catch {}
  };
  const clearSession = async () => {
    FloatingBubble?.hideBubble?.(); FloatingBubble?.hideRideOffer?.();
    try { await AsyncStorage.multiRemove([AUTH_KEY, AUTH_TOKEN_KEY]); } catch {}
    setUser(null); setToken(''); setActiveRide(null); setQueuedRide(null); setPendingPayRide(null); setIsOnline(false);
  };

  useEffect(() => {
    FloatingBubble?.setKeepScreenOn?.(true); loadSurge();
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(AUTH_KEY), rawTkn = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
        if (raw) {
          const parsed = JSON.parse(raw), tkn = parsed?.token || rawTkn;
          if (tkn && parsed?.user) { setToken(tkn); setUser(parsed.user); setIsOnline(!!parsed.user?.driverProfile?.is_online); refreshProfile(tkn); }
        } else if (rawTkn) { setToken(rawTkn); refreshProfile(rawTkn); }
      } catch {}
      setAuthLoaded(true);
    })();
  }, []);

  useEffect(() => {
    const handleOverlayAct = async (act) => {
      if (!act?.action || !act?.rideId) return;
      const rid = Number(act.rideId) || act.rideId;
      if (act.action === 'ACCEPT' && tokenRef.current) acceptRide(rid);
      else if (act.action === 'DECLINE') declineRide(rid);
    };
    const appSub = AppState.addEventListener('change', async (nextState) => {
      appStateRef.current = nextState; bgBridge.appState = nextState;
      if (nextState === 'active') {
        FloatingBubble?.hideBubble?.(); FloatingBubble?.setKeepScreenOn?.(true);
        try { const pending = await FloatingBubble?.consumePendingAction?.(); if (pending) handleOverlayAct(pending); } catch {}
      } else if (nextState === 'background' && isOnlineRef.current && tokenRef.current) {
        FloatingBubble?.showBubble?.();
        if (currentOfferRef.current) showOverlayOfferNow(currentOfferRef.current);
      }
    });
    const evSub = DeviceEventEmitter.addListener('onOverlayRideAction', handleOverlayAct);
    return () => { appSub.remove(); evSub.remove(); };
  }, []);

  const startRingtone = async () => {
    try { await setAudioModeAsync({ playsInSilentMode: true, shouldRouteThroughEarpiece: false }); ringPlayer.loop = true; ringPlayer.volume = 1.0; await ringPlayer.seekTo(0); ringPlayer.play(); } catch { try { ringPlayer.play(); } catch {} }
    try { Vibration.vibrate([0, 600, 350], true); } catch {}
  };
  const stopRingtone = () => { try { ringPlayer.loop = false; ringPlayer.pause(); } catch {} try { Vibration.cancel(); } catch {} };

  useEffect(() => {
    if (activeRide && activeRide.status !== 'STARTED') { stopRingtone(); FloatingBubble?.hideRideOffer?.(); setAvailableRides([]); setSkippedIds([]); Notifications.dismissAllNotificationsAsync().catch(() => {}); }
  }, [activeRide?.id, activeRide?.status]);
  useEffect(() => { if (queuedRide) { stopRingtone(); FloatingBubble?.hideRideOffer?.(); setAvailableRides([]); } }, [queuedRide?.id]);

  useEffect(() => {
    (async () => {
      try {
        await setAudioModeAsync({ playsInSilentMode: true, shouldRouteThroughEarpiece: false }); await Notifications.requestPermissionsAsync();
        if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('ride-alerts', { name: 'Zoddir Ride Alerts', importance: Notifications.AndroidImportance.MAX, vibrationPattern: [0, 500, 200, 500], sound: 'default' });
        await Notifications.setNotificationCategoryAsync('NEW_RIDE', [{ identifier: 'ACCEPT_NOW', buttonTitle: 'Accept Ride', options: { opensAppToForeground: true } }]);
      } catch {}
    })();
    const sub = Notifications.addNotificationResponseReceivedListener((resp) => {
      setTab('HOME'); const rId = resp?.notification?.request?.content?.data?.rideId;
      if (resp?.actionIdentifier === 'ACCEPT_NOW' && rId && tokenRef.current) acceptRide(rId);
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
          if (bg.granted) await Location.startLocationUpdatesAsync(BG_LOC_TASK, { accuracy: Location.Accuracy.Balanced, timeInterval: 5000, foregroundService: { notificationTitle: 'Zoddir Driver Online', notificationBody: 'Listening for requests...', notificationColor: '#00D2B8' } });
        } else if (!isOnline && started) await Location.stopLocationUpdatesAsync(BG_LOC_TASK);
      } catch {}
    };
    syncBgService(); if (!isOnline) FloatingBubble?.hideBubble?.();
  }, [isOnline]);
  useEffect(() => {
    if (!isOnline || !user?.id) return;
    const hb = setInterval(() => {
      axios.post(`${API}/api/driver/status`, { is_online: true, lat: driverLocRef.current.lat, lng: driverLocRef.current.lng }, { headers: { Authorization: `Bearer ${tokenRef.current}` } }).catch(() => {});
    }, 45000);
    return () => clearInterval(hb);
  }, [isOnline, user?.id]);

  useEffect(() => {
    const syncTripAudio = async () => {
      if (recordOnTrip && activeRide?.status === 'STARTED' && !isTripRecording) {
        try { const p = await AudioModule.requestRecordingPermissionsAsync(); if (p.granted) { await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await tripRecorder.prepareToRecordAsync(); tripRecorder.record(); setIsTripRecording(true); } } catch {}
      } else if (isTripRecording && activeRide?.status !== 'STARTED') {
        try { await tripRecorder.stop(); await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); if (tripRecorder.uri) setSavedTripAudioUri(tripRecorder.uri); } catch {}
        setIsTripRecording(false);
      }
    };
    syncTripAudio();
  }, [activeRide?.status, recordOnTrip]);
  useEffect(() => {
    bgBridge.triggerBgAlert = (r) => {
      setAvailableRides((prev) => [r, ...prev.filter((x) => x.id !== r.id)]);
      triggerRidePopup(r);
      startRingtone();
      showOverlayOfferNow(r);
    };
    return () => { bgBridge.triggerBgAlert = null; };
  }, []);

  useEffect(() => {
    if (!currentOffer) { stopRingtone(); FloatingBubble?.hideRideOffer?.(); setOfferSec(10); return; }
    const dur = currentOffer.is_bidding ? 45 : 10;
      const expiresAt = Date.now() + dur * 1000;
      setOfferSec(dur); setBidAmount(String(currentOffer.estimated_fare || '')); setBidNote(''); startRingtone();
      if (appStateRef.current !== 'active') showOverlayOfferNow(currentOffer);
      const iv = setInterval(() => {
        const rem = Math.max(0, Math.ceil((expiresAt - Date.now()) / 1000));
        setOfferSec(rem);
        if (rem <= 0) { clearInterval(iv); stopRingtone(); declineRide(currentOffer.id); }
      }, 400);
    return () => { clearInterval(iv); stopRingtone(); FloatingBubble?.hideRideOffer?.(); };
  }, [currentOffer?.id]);

  useEffect(() => {
    if (activeRide?.status === 'STARTED' && activeRide.started_at) { const iv = setInterval(() => setTripSec(Math.max(0, Math.floor((Date.now() - new Date(activeRide.started_at).getTime()) / 1000))), 1000); return () => clearInterval(iv); } else setTripSec(0);
  }, [activeRide?.status, activeRide?.started_at]);
  useEffect(() => {
    if (activeRide?.status === 'ARRIVED' && activeRide.driver_arrived_at) { const iv = setInterval(() => setWaitSec(Math.max(0, Math.floor((Date.now() - new Date(activeRide.driver_arrived_at).getTime()) / 1000))), 1000); return () => clearInterval(iv); } else setWaitSec(0);
  }, [activeRide?.status, activeRide?.driver_arrived_at]);

  useEffect(() => {
    if (!activeRide && !currentOffer) { lastRouteFetchRef.current = { key: '', lat: 0, lng: 0, time: 0 }; return setRouteCoords([]); }
    if (!activeRide && currentOffer) {
      const oKey = `OFFER_${currentOffer.id}`; if (lastRouteFetchRef.current.key === oKey) return;
      lastRouteFetchRef.current = { key: oKey, lat: driverLoc.lat, lng: driverLoc.lng, time: Date.now() };
      const wp = [[driverLoc.lng, driverLoc.lat], [currentOffer.pickup_lng, currentOffer.pickup_lat], ...offerStops.map((s) => [s.lng, s.lat]), [currentOffer.drop_lng, currentOffer.drop_lat]];
      axios.get(`${API}/api/route/shortest?waypoints=${encodeURIComponent(wp.map(([lng, lat]) => `${lng},${lat}`).join(';'))}`, { timeout: 3500 }).then((r) => { if (r.data.route_coords?.length) setRouteCoords(r.data.route_coords); }).catch(() => setRouteCoords(wp.map(([lng, lat]) => [lat, lng])));
      return;
    }
    const stList = Array.isArray(activeRide.meta_json?.stops) ? activeRide.meta_json.stops : [], routeKey = `${activeRide.id}_${activeRide.status}_${activeRide.drop_lat}_${activeRide.drop_lng}_${stList.length}`;
    const prev = lastRouteFetchRef.current, now = Date.now(), curCoords = routeCoordsRef.current;
    if (prev.key === routeKey && curCoords.length >= 2) {
      const { idx, distKm } = getClosestRoutePoint(driverLoc.lat, driverLoc.lng, curCoords);
      if (distKm <= 0.04) { if (idx > 0) setRouteCoords([[driverLoc.lat, driverLoc.lng], ...curCoords.slice(idx)]); if (now - prev.time < 12000) return; } else if (now - prev.time < 2500) return;
    }
    lastRouteFetchRef.current = { key: routeKey, lat: driverLoc.lat, lng: driverLoc.lng, time: now };
    const waypoints = ['ACCEPTED', 'ARRIVED'].includes(activeRide.status) ? [[driverLoc.lng, driverLoc.lat], [activeRide.pickup_lng, activeRide.pickup_lat]] : [[driverLoc.lng, driverLoc.lat], ...stList.map((s) => [s.lng, s.lat]), [activeRide.drop_lng, activeRide.drop_lat]];
    axios.get(`${API}/api/route/shortest?waypoints=${encodeURIComponent(waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';'))}`, { timeout: 3500 }).then((r) => { if (r.data.route_coords?.length) setRouteCoords([[driverLoc.lat, driverLoc.lng], ...r.data.route_coords]); }).catch(() => { if (!curCoords.length) setRouteCoords(waypoints.map(([lng, lat]) => [lat, lng])); });
  }, [activeRide?.id, activeRide?.status, activeRide?.drop_lat, activeRide?.drop_lng, activeRide?.meta_json, currentOffer?.id, driverLoc.lat, driverLoc.lng]);

  const loadSurge = () => {
    axios.get(`${API}/api/surge/active`).then((r) => { setSurgeZones(r.data.zones || []); setPeakHour(r.data.peak_hour || null); }).catch(() => {});
    axios.get(`${API}/api/settings/public`).then((r) => {
      const s = r.data || {}; setPubSettings(s); const gs = getGoogleSignin();
      if (s.google_web_client_id && gs) { try { gs.configure({ webClientId: s.google_web_client_id }); } catch {} }
    }).catch(() => {});
  };
  const triggerRidePopup = async (ride) => {
    if (notifiedIds.current.has(ride.id)) return; notifiedIds.current.add(ride.id);
    try { await Notifications.scheduleNotificationAsync({ content: { title: `${ride.is_bidding ? 'Bid Req: ' : 'New '}${getFullVehicleName(ride.vehicle_type)} • BDT ${ride.estimated_fare}`, body: `${ride.pickup_address} -> ${ride.drop_address}`, data: { rideId: ride.id }, categoryIdentifier: 'NEW_RIDE', sound: 'default', priority: Notifications.AndroidNotificationPriority.MAX }, trigger: null }); } catch {}
  };
  const refreshProfile = async (overrideToken = null) => {
    const tkn = overrideToken || tokenRef.current; if (!tkn) return;
    try { const res = await axios.get(`${API}/api/driver/profile`, { headers: { Authorization: `Bearer ${tkn}` } }); setUser(res.data.user); setIsOnline(!!res.data.user?.driverProfile?.is_online); saveSession(tkn, res.data.user); } catch (err) { if (err.response?.status === 401) { Alert.alert('Session Expired', 'Please sign in again.'); clearSession(); } }
  };
  const loadWallet = async () => {
    const tkn = tokenRef.current; if (!tkn) return;
    try { const res = await axios.get(`${API}/api/driver/wallet`, { headers: { Authorization: `Bearer ${tkn}` } }); setWallet(res.data.wallet || { balance: 0, total_earned: 0, today_earned: 0, total_withdrawn: 0 }); setTxns(res.data.transactions || []); setWithdraws(res.data.withdraws || []); setDuePayments(res.data.duePayments || []); } catch {}
  };
  const loadQuests = async () => { const tkn = tokenRef.current; if (!tkn) return; try { const res = await axios.get(`${API}/api/driver/quests`, { headers: { Authorization: `Bearer ${tkn}` } }); setQuests(res.data.quests || []); } catch {} };

  useEffect(() => {
    if (!user?.id || !token) return; loadWallet(); loadQuests(); loadSurge();
    const socket = io(API, { transports: ['websocket'] });
      setCommSocket(socket);
      socket.on('connect', () => socket.emit('join_room', { role: 'DRIVER', userId: user.id }));
      socket.on('new_ride_request', (ride) => {
      const cur = activeRideRef.current; if (cur && (cur.status !== 'STARTED' || queuedRideRef.current)) return;
      setAvailableRides((prev) => [ride, ...prev.filter((r) => r.id !== ride.id)]);
      triggerRidePopup(ride);
      if (appStateRef.current !== 'active') showOverlayOfferNow(ride);
    });
    socket.on('ride_offer_cancelled', ({ id }) => { setAvailableRides((prev) => prev.filter((r) => r.id !== id)); });
    socket.on('online_call_incoming', () => setCommModal({ visible: true, mode: 'CALL', incoming: true }));
    socket.on('bid_accepted', (ride) => { stopRingtone(); FloatingBubble?.hideRideOffer?.(); setActiveRide(ride); setAvailableRides([]); setSkippedIds([]); showToast('Bid Accepted!', 'Rider chose your bid!', 'checkmark-circle'); });
    socket.on('fare_proposal_responded', (d) => {
      if (d?.ride) setActiveRide((prev) => ({ ...(prev || {}), ...d.ride }));
      showToast(d?.accepted ? 'Fare Approved!' : 'Fare Declined', d?.accepted ? `Rider accepted new fare ৳${d.ride?.estimated_fare}` : 'Rider kept original fare', d?.accepted ? 'checkmark-circle' : 'close-circle');
    });
    socket.on('ride_route_updated', (data) => {
      setActiveRide((prev) => ({ ...(prev || {}), ...data.ride })); if (data.route_coords) setRouteCoords(data.route_coords);
      if (data.is_bidding) setProposeAmt(String(data.ride?.estimated_fare || ''));
      try { Vibration.vibrate([0, 400, 200, 400]); } catch {}
      showToast('Route Updated by Rider', data.is_bidding ? 'Rider changed stops — you can propose new fare!' : `New Fare: BDT ${data.new_fare}`, 'map');
    });
    socket.on('ride_cancelled', (cRide) => {
      stopRingtone(); FloatingBubble?.hideRideOffer?.();
      if (queuedRideRef.current && cRide?.id === queuedRideRef.current.id) { setQueuedRide(null); showToast('Queued Ride Cancelled', 'Next rider cancelled.', 'close-circle'); }
      else { setActiveRide(null); setPinModal(false); setDriverCancelModal(false); showToast('Trip Cancelled', 'The trip was cancelled.', 'close-circle'); }
    });

    let watchSub = null;
    const startLiveWatch = async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync(); if (status !== 'granted') return;
        const pushCoords = (loc, force = false) => {
          if (!loc?.coords) return;
          const acc = loc.coords.accuracy || 10, spd = loc.coords.speed ?? 0, cur = driverLocRef.current;
          if (!force && acc > 35) return;
          if (!force && cur.lat && cur.lng && calcKm(cur.lat, cur.lng, loc.coords.latitude, loc.coords.longitude) < 0.015 && spd < 0.8) return;
          const coords = { lat: loc.coords.latitude, lng: loc.coords.longitude, accuracy: acc };
          driverLocRef.current = coords; bgBridge.loc = coords; setDriverLoc(coords);
          const curRide = activeRideRef.current, qRide = queuedRideRef.current;
          if (isOnlineRef.current || curRide) socket.emit('driver_location_update', { driverId: user.id, vehicleType: user.driverProfile?.vehicle_type || 'BIKE', lat: coords.lat, lng: coords.lng, accuracy: coords.accuracy, activeRideId: curRide?.id || null, riderId: curRide?.rider_id || qRide?.rider_id || null, isStarted: curRide?.status === 'STARTED' });
        };
        const last = await Location.getLastKnownPositionAsync({ maxAge: 60000 }); if (last) pushCoords(last, true);
        Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).then((l) => pushCoords(l, true)).catch(() => {});
        watchSub = await Location.watchPositionAsync({ accuracy: Location.Accuracy.BestForNavigation, timeInterval: 2000, distanceInterval: 8 }, (l) => pushCoords(l, false));
      } catch {}
    };
    startLiveWatch(); const surgeTimer = setInterval(loadSurge, 15000);
    const pollActive = async () => {
      try {
        const act = await axios.get(`${API}/api/rides/my-active`, { headers: { Authorization: `Bearer ${token}` } });
        const actRide = act.data.ride || null, qRide = act.data.queued_ride || null, pendPay = act.data.pending_payment_ride || null;
        const pollSig = JSON.stringify({ a: actRide?.id + '_' + actRide?.status + '_' + actRide?.drop_lat + '_' + actRide?.estimated_fare + '_' + actRide?.fare_proposal_status, q: qRide?.id + '_' + qRide?.status, p: pendPay?.id });
        if (pollSig !== lastPollHashRef.current) { lastPollHashRef.current = pollSig; setActiveRide(actRide); setQueuedRide(qRide); if (!actRide && pendPay) setPendingPayRide(pendPay); else if (!pendPay) setPendingPayRide(null); }
        const allowOffers = isOnlineRef.current && (!actRide || (actRide.status === 'STARTED' && !qRide));
        if (allowOffers) {
          const curLoc = driverLocRef.current, av = await axios.get(`${API}/api/rides/available?lat=${curLoc.lat}&lng=${curLoc.lng}`, { headers: { Authorization: `Bearer ${token}` } });
          const fetched = av.data.rides || []; setAvailableRides((prev) => (JSON.stringify(prev.map(x => x.id)) === JSON.stringify(fetched.map(x => x.id)) ? prev : fetched));
          if (fetched.length) { triggerRidePopup(fetched[0]); if (appStateRef.current !== 'active') showOverlayOfferNow(fetched[0]); }
        } else setAvailableRides((prev) => (prev.length ? [] : prev));
      } catch {}
    };
    pollActive(); const pollTimer = setInterval(pollActive, 3500);
    return () => { socket.disconnect(); if (watchSub) watchSub.remove(); clearInterval(pollTimer); clearInterval(surgeTimer); };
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

  const handleGoogleAuth = async (chosenVehicle = null, isRegMode = false) => {
    const gs = getGoogleSignin();
    if (!gs) {
      if (isRegMode) { setIsRegister(true); return; }
      return Alert.alert('APK Required', bn ? 'Google Sign-In শুধু EAS Build করা আসল APK-তে কাজ করে।' : 'Google Sign-In works in the built APK (not Expo Go).');
    }
    const webId = pubSettings.google_web_client_id;
    if (!webId) return Alert.alert('Google Setup Needed', bn ? 'অ্যাডমিন প্যানেলের Settings থেকে Google Web Client ID যোগ করুন।' : 'Admin needs to add Google Web Client ID in Settings.');
    setLoading(true);
    try {
      let idToken = chosenVehicle ? gIdToken : null;
      if (!idToken) {
        gs.configure({ webClientId: webId }); await gs.hasPlayServices({ showPlayServicesUpdateDialog: true });
        try { await gs.signOut(); } catch {}
        const resp = await gs.signIn(), idToken = resp?.data?.idToken || resp?.idToken;
          if (resp?.type === 'cancelled') { setLoading(false); return; }
          if (!idToken) { setLoading(false); return Alert.alert('Google Sign-In', bn ? 'কোনো Gmail অ্যাকাউন্ট নির্বাচন করা হয়নি। এগিয়ে যেতে একটি Google অ্যাকাউন্ট বেছে নিন।' : 'No Gmail account selected. Please choose a Google account to continue.'); }
          setGIdToken(idToken);
      }
      const res = await axios.post(`${API}/api/auth/google`, { id_token: idToken, role: 'DRIVER', vehicle_type: chosenVehicle || undefined, mode: (isRegMode || (!chosenVehicle && isRegister)) ? 'REGISTER' : 'LOGIN' });
      if (res.data.choose_vehicle) { setGMultiVehicles(res.data.vehicles); setLoading(false); return; }
      setGMultiVehicles([]);
      if (res.data.needs_completion) {
        const exList = res.data.existing_vehicles || [];
        setGExistingVehicles(exList);
        const firstFree = VEHICLE_CHOICES.find((v) => !exList.includes(v.key))?.key || 'BIKE';
        setGVehicle(firstFree); setGName(res.data.google_profile?.name || ''); setGEmail(res.data.google_profile?.email || '');
        setGPhone(''); setGPlate(''); setGFinishModal(true);
      } else {
        setToken(res.data.token); setUser(res.data.user); setIsOnline(!!res.data.user?.driverProfile?.is_online);
        await saveSession(res.data.token, res.data.user);
      }
    } catch (err) { if (err?.code !== 'SIGN_IN_CANCELLED') Alert.alert('Google Sign-In', err.response?.data?.error || err.message || 'Sign-in failed'); }
    setLoading(false);
  };

  const submitGoogleFinish = async () => {
    if (!gName.trim() || !gPhone.trim()) return Alert.alert('Required', bn ? 'আপনার নাম ও মোবাইল নম্বর দিন' : 'Enter your full name and mobile number');
    if (gExistingVehicles.includes(gVehicle)) return Alert.alert('Already Registered', bn ? 'এই ইমেইলে এই ক্যাটাগরি আগেই খোলা আছে। অন্য ক্যাটাগরি সিলেক্ট করুন।' : 'Category already registered under this Google email.');
    setLoading(true);
    try {
      const formattedPhone = gPhone.startsWith('+') ? gPhone.trim() : `${country.code}${gPhone.trim().replace(/^0+/, '')}`;
      const res = await axios.post(`${API}/api/auth/google-complete`, { id_token: gIdToken, role: 'DRIVER', name: gName.trim(), phone: formattedPhone, vehicle_type: gVehicle, plate_number: gPlate.trim() });
      setGFinishModal(false); setGMultiVehicles([]); setGExistingVehicles([]); setToken(res.data.token); setUser(res.data.user);
      setIsOnline(!!res.data.user?.driverProfile?.is_online); await saveSession(res.data.token, res.data.user);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Could not complete registration'); }
    setLoading(false);
  };

  const sendForgotCode = async () => {
    if (fMode === 'WA' && !fPhone.trim()) return Alert.alert('Required', bn ? 'আপনার মোবাইল নম্বর দিন' : 'Enter your mobile number');
    if (fMode === 'EMAIL' && !fEmail.trim()) return Alert.alert('Required', 'Enter email');
    setLoading(true);
    try {
      const res = fMode === 'WA'
        ? await axios.post(`${API}/api/auth/forgot-whatsapp`, { phone: fPhone.trim(), dial_code: country.code, role: 'DRIVER' })
        : await axios.post(`${API}/api/auth/forgot-password`, { email: fEmail, role: 'DRIVER' });
      setFSent(true); Alert.alert('Sent', res.data.message || 'OTP sent!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };
  const submitResetPassword = async () => {
    if (!fCode || !fNewPass) return Alert.alert('Required', 'Enter code & new password');
    setLoading(true);
    try {
      if (fMode === 'WA') await axios.post(`${API}/api/auth/reset-whatsapp`, { phone: fPhone.trim(), dial_code: country.code, role: 'DRIVER', code: fCode, new_password: fNewPass });
      else await axios.post(`${API}/api/auth/reset-password`, { email: fEmail, role: 'DRIVER', code: fCode, new_password: fNewPass });
      Alert.alert('Success', bn ? 'পাসওয়ার্ড পরিবর্তন হয়েছে!' : 'Password changed!');
      setForgotOpen(false); setFSent(false); setFCode(''); setFNewPass('');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Invalid code'); }
    setLoading(false);
  };
  
  const toggleOnline = async (val) => {
    try {
      await axios.post(`${API}/api/driver/status`, { is_online: val, lat: driverLocRef.current.lat, lng: driverLocRef.current.lng }, { headers: { Authorization: `Bearer ${token}` } });
      setIsOnline(val);
      if (!val) { stopRingtone(); FloatingBubble?.hideBubble?.(); FloatingBubble?.hideRideOffer?.(); setAvailableRides([]); setSkippedIds([]); }
      else if (FloatingBubble) {
        const canDraw = await FloatingBubble.canDrawOverlays();
        if (!canDraw) Alert.alert(bn ? 'ফ্লোটিং Z আইকন পারমিশন' : 'Enable Floating Z Bubble', bn ? '"Display over other apps" পারমিশন চালু করুন।' : 'Allow "Display over other apps" when minimized.', [{ text: 'Later', style: 'cancel' }, { text: 'Allow Now', onPress: () => FloatingBubble.requestOverlayPermission() }]);
      }
    } catch (err) { Alert.alert('Notice', err.response?.data?.error || 'Approval required'); refreshProfile(); }
  };

  const acceptRide = async (id) => {
    if (activeRide && (activeRide.status !== 'STARTED' || queuedRide)) return;
    const cur = activeRideRef.current; if (cur && (cur.status !== 'STARTED' || queuedRideRef.current)) return;
    stopRingtone(); FloatingBubble?.hideRideOffer?.(); setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${id}/accept`, { lat: driverLocRef.current.lat, lng: driverLocRef.current.lng }, { headers: { Authorization: `Bearer ${tokenRef.current}` } });
      if (res.data.is_queued) { setQueuedRide(res.data.ride); showToast(bn ? '২য় ট্রিপ যুক্ত হয়েছে!' : 'Next Trip Queued!', bn ? '১ম ট্রিপ শেষ হওয়ার পর এটি চালু হবে।' : 'Starts after current trip.', 'layers'); }
      else setActiveRide(res.data.ride);
      setAvailableRides([]); setSkippedIds([]); refreshProfile(); Notifications.dismissAllNotificationsAsync().catch(() => {});
    } catch (err) { if (!activeRide && !String(err.response?.data?.error || '').toLowerCase().includes('active trip')) Alert.alert('Unavailable', err.response?.data?.error || 'Ride taken'); }
    setLoading(false);
  };

  const submitBid = async (id) => {
    const amt = Number(bidAmount || 0); if (amt <= 0) return Alert.alert('Required', bn ? 'সঠিক ভাড়ার পরিমাণ দিন' : 'Enter a valid bid amount');
    stopRingtone(); FloatingBubble?.hideRideOffer?.(); setLoading(true);
    try {
      await axios.post(`${API}/api/rides/${id}/bid`, { bid_amount: amt, note: bidNote.trim() }, { headers: { Authorization: `Bearer ${tokenRef.current}` } });
      setSkippedIds((prev) => [...prev, id]); setAvailableRides((prev) => prev.filter((r) => r.id !== id));
      showToast(bn ? 'অফার পাঠানো হয়েছে!' : 'Bid Sent!', bn ? `৳${amt} অফার যাত্রীকে পাঠানো হয়েছে।` : `Sent ৳${amt} bid to rider.`, 'checkmark-circle');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Bid failed'); }
    setLoading(false);
  };

  const proposeUpdatedFare = async () => {
    if (!activeRide || !proposeAmt || Number(proposeAmt) <= 0) return Alert.alert('Required', 'Enter valid new fare');
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${activeRide.id}/propose-fare`, { proposed_fare: Number(proposeAmt) }, { headers: { Authorization: `Bearer ${token}` } });
      setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride }));
      showToast('New Fare Sent', 'Waiting for rider approval.', 'cash');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const declineRide = async (id) => {
    const numId = Number(id) || id; stopRingtone(); FloatingBubble?.hideRideOffer?.();
    setSkippedIds((prev) => [...prev, numId]); setAvailableRides((prev) => prev.filter((r) => r.id !== numId));
    try { await axios.post(`${API}/api/rides/${numId}/decline`, {}, { headers: { Authorization: `Bearer ${tokenRef.current}` } }); } catch {}
  };
  const markArrived = async () => {
    if (!activeRide) return;
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${activeRide.id}/arrived`, {}, { headers: { Authorization: `Bearer ${token}` } });
      setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride }));
      showToast('Arrived at Pickup', 'Rider notified.', 'location');
    } catch (err) {
      Alert.alert('Notice', err.response?.data?.error || 'Arrived status updated');
    } finally {
      setLoading(false);
    }
  };
  const verifyPinAndStart = async () => { if (!riderPinInput || riderPinInput.length < 4) return Alert.alert('PIN Required', 'Enter 4-digit PIN'); setLoading(true); try { const res = await axios.post(`${API}/api/rides/${activeRide.id}/start`, { pin: riderPinInput, lat: driverLocRef.current.lat, lng: driverLocRef.current.lng }, { headers: { Authorization: `Bearer ${token}` } }); setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride })); setPinModal(false); setRiderPinInput(''); } catch (err) { Alert.alert('Wrong PIN', err.response?.data?.error || 'Invalid PIN'); } setLoading(false); };
  const driverCancelTrip = async (reason, targetRideId = null) => { const rid = targetRideId || activeRide?.id; if (!rid) return; setLoading(true); try { await axios.post(`${API}/api/rides/${rid}/cancel`, { reason }, { headers: { Authorization: `Bearer ${token}` } }); if (queuedRideRef.current && rid === queuedRideRef.current.id) setQueuedRide(null); else setActiveRide(null); setDriverCancelModal(false); showToast('Trip Cancelled', bn ? 'ট্রিপ বাতিল হয়েছে' : 'Cancelled.', 'close-circle'); } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Cannot cancel'); } setLoading(false); };

  const completeRide = async () => {
    if (!activeRide) return; setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/${activeRide.id}/complete`, { lat: driverLocRef.current.lat, lng: driverLocRef.current.lng }, { headers: { Authorization: `Bearer ${token}` } });
      const completed = { ...res.data.ride, new_balance: res.data.wallet_balance }, nextQ = queuedRideRef.current;
      setActiveRide(nextQ || null); setQueuedRide(null); lastRouteFetchRef.current = { key: '', lat: 0, lng: 0, time: 0 }; loadWallet(); loadQuests();
      if (res.data.due_suspended) { refreshProfile(); Alert.alert(bn ? 'আইডি সাময়িক বন্ধ' : 'Due Limit Reached', bn ? 'Due পরিশোধ করুন।' : 'Settle your due in Wallet.'); }
      if (res.data.quest_rewards?.length) showToast('Quest Bonus Earned!', res.data.quest_rewards.map((q) => `${q.title}: +৳${q.bonus_amount}`).join(', '), 'trophy');
      if (completed.payment_method !== 'CASH' && completed.payment_status === 'PENDING') setPendingPayRide(completed); else setTripReceipt(completed);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };
  const confirmDigitalPaymentReceived = async () => { if (!pendingPayRide) return; setLoading(true); try { await axios.post(`${API}/api/rides/${pendingPayRide.id}/confirm-payment`, {}, { headers: { Authorization: `Bearer ${token}` } }); const doneRide = { ...pendingPayRide, payment_status: 'PAID' }; setPendingPayRide(null); setTripReceipt(doneRide); } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); } setLoading(false); };

  const searchDestPlaces = (txt) => {
    setDestQuery(txt); if (destTimerRef.current) clearTimeout(destTimerRef.current);
    if (txt.trim().length < 2) { setDestResults([]); setDestSearching(false); return; }
    setDestSearching(true);
    destTimerRef.current = setTimeout(async () => { try { const res = await axios.get(`${API}/api/places/search?q=${encodeURIComponent(txt)}&lat=${driverLoc.lat}&lng=${driverLoc.lng}`); setDestResults(res.data.places || []); } catch { setDestResults([]); } setDestSearching(false); }, 150);
  };
  const savePreferredDestination = async () => { if (!selectedDest) return Alert.alert('Select Destination', 'Select a destination'); setLoading(true); try { await axios.post(`${API}/api/driver/destination`, { address: selectedDest.name, lat: selectedDest.lat, lng: selectedDest.lng }, { headers: { Authorization: `Bearer ${token}` } }); await refreshProfile(); setDestModal(false); setDestConfirmPopup(selectedDest.name); setSelectedDest(null); setDestQuery(''); setDestResults([]); } catch (err) { Alert.alert('Unavailable', err.response?.data?.error || 'Failed'); } setLoading(false); };
  const clearPreferredDestination = async () => { setLoading(true); try { await axios.post(`${API}/api/driver/destination`, { clear: true }, { headers: { Authorization: `Bearer ${token}` } }); await refreshProfile(); setDestRemoveModal(false); showToast('Destination Cleared', 'Normal ride matching', 'checkmark-circle'); } catch {} setLoading(false); };
  const openGoogleMapsNav = (cLat = null, cLng = null) => {
    if (cLat && cLng) return Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${cLat},${cLng}`).catch(() => {});
    if (!activeRide) return;
    const isPickup = ['ACCEPTED', 'ARRIVED'].includes(activeRide.status);
    const dLat = isPickup ? activeRide.pickup_lat : activeRide.drop_lat;
    const dLng = isPickup ? activeRide.pickup_lng : activeRide.drop_lng;
    Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${dLat},${dLng}`).catch(() => {});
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
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 6 }}>{t.selectVehType} (Ride / Ambulance / Truck)</Text>
              <TouchableOpacity style={styles.dropdownBox} onPress={() => setVehDropOpen(true)}><Text style={{ fontWeight: '800', fontSize: 14, color: '#0F172A', flex: 1 }} numberOfLines={1}>{getFullVehicleName(regVehicle)}</Text><Ionicons name="chevron-down" size={20} color="#0F172A" /></TouchableOpacity>
              <TextInput style={styles.input} placeholder={t.platePh} value={regPlate} onChangeText={setRegPlate} />
              <TextInput style={styles.input} placeholder={bn ? 'রেফারেল ড্রাইভারের ফোন (ঐচ্ছিক)' : 'Referral Driver Phone (Optional)'} keyboardType="phone-pad" value={regReferral} onChangeText={setRegReferral} />
            </>
          )}
          <View style={styles.phoneRow}>
            <TouchableOpacity style={styles.flagBox} onPress={() => setCountryModal(true)}><Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>{country.flag} {country.code} ▾</Text></TouchableOpacity>
            <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} placeholder={t.mobilePh} keyboardType="phone-pad" value={phone} onChangeText={(tx) => { setPhone(tx); setMultiVehicles([]); }} />
          </View>
          <TextInput style={[styles.input, { marginTop: 12 }]} placeholder={t.passPh} secureTextEntry value={password} onChangeText={setPassword} />
          {!isRegister && <TouchableOpacity onPress={() => setForgotOpen(true)} style={{ alignSelf: 'flex-end', marginBottom: 8 }}><Text style={{ color: '#00D2B8', fontWeight: '700', fontSize: 13 }}>{t.forgotPass}</Text></TouchableOpacity>}
          {multiVehicles.length > 0 && (
            <View style={{ marginBottom: 12 }}><Text style={{ fontWeight: '800', color: '#0F172A', marginBottom: 6 }}>{bn ? 'কোন গাড়ির ID-তে লগইন করবেন বেছে নিন:' : 'Select Vehicle ID:'}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{multiVehicles.map((mv) => <TouchableOpacity key={mv} style={styles.vGridChip} onPress={() => handleAuth(mv)}><Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 12, textAlign: 'center' }} numberOfLines={2}>{getFullVehicleName(mv)}</Text></TouchableOpacity>)}</View></View>
          )}
          {gMultiVehicles.length > 0 && (
            <View style={{ marginBottom: 12 }}><Text style={{ fontWeight: '800', color: '#0F172A', marginBottom: 6 }}>{bn ? 'Google অ্যাকাউন্টের গাড়ির ID বেছে নিন:' : 'Select Vehicle ID:'}</Text><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{gMultiVehicles.map((mv) => <TouchableOpacity key={mv} style={[styles.vGridChip, { backgroundColor: '#A3E635' }]} onPress={() => handleGoogleAuth(mv)}><Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 12, textAlign: 'center' }} numberOfLines={2}>{getFullVehicleName(mv)}</Text></TouchableOpacity>)}</View></View>
          )}
          <TouchableOpacity style={styles.navyBtn} onPress={() => handleAuth()} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{isRegister ? t.regBtn : t.loginBtn}</Text>}</TouchableOpacity>
          <View style={styles.orRow}><View style={styles.orLine} /><Text style={{ color: '#94a3b8', fontSize: 12, fontWeight: '700' }}>or</Text><View style={styles.orLine} /></View>
          <TouchableOpacity style={styles.googleBtn} onPress={() => handleGoogleAuth(null, false)} disabled={loading}><View style={styles.googleG}><Text style={{ fontWeight: '900', fontSize: 15, color: '#EA4335' }}>G</Text></View><Text style={{ fontWeight: '800', fontSize: 15, color: '#0F172A' }}>{bn ? 'Google দিয়ে চালিয়ে যান' : 'Continue with Google'}</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { if (isRegister) setIsRegister(false); else handleGoogleAuth(null, true); }} style={{ marginTop: 16, alignItems: 'center', marginBottom: 30 }}><Text style={{ color: '#00D2B8', fontWeight: '800' }}>{isRegister ? t.haveAcc : t.newAcc}</Text></TouchableOpacity>
        </ScrollView>

        <Modal visible={vehDropOpen || gVehDropOpen} transparent animationType="fade">
          <View style={styles.modalBg}><View style={[styles.receiptCard, { maxHeight: '80%' }]}>
            <Text style={{ fontSize: 18, fontWeight: '900', color: '#0F172A', marginBottom: 10 }}>{bn ? 'গাড়ি / অ্যাম্বুলেন্স / ট্রাক ক্যাটাগরি' : 'Select Category'}</Text>
            <ScrollView showsVerticalScrollIndicator={false}>
              {['Ride-Sharing', 'Emergency Ambulance', 'Truck & Cargo'].map((grp) => (
                <View key={grp} style={{ marginBottom: 10 }}>
                  <Text style={{ fontSize: 11, fontWeight: '900', color: '#00D2B8', backgroundColor: '#0F172A', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6, marginBottom: 4 }}>{grp}</Text>
                  {VEHICLE_CHOICES.filter((vc) => vc.group === grp).map((vc) => {
                    const curV = gVehDropOpen ? gVehicle : regVehicle, alreadyOwned = gVehDropOpen && gExistingVehicles.includes(vc.key);
                    return (
                      <TouchableOpacity key={vc.key} disabled={alreadyOwned} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 11, borderBottomWidth: 1, borderColor: '#f1f5f9', opacity: alreadyOwned ? 0.45 : 1 }} onPress={() => { if (gVehDropOpen) { setGVehicle(vc.key); setGVehDropOpen(false); } else { setRegVehicle(vc.key); setVehDropOpen(false); } }}>
                        <View style={{ flex: 1 }}><Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>{vc.label}</Text>{alreadyOwned && <Text style={{ fontSize: 10, color: '#059669', fontWeight: '800' }}>Already Registered</Text>}</View>
                        <Ionicons name={curV === vc.key ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={curV === vc.key ? '#00D2B8' : '#cbd5e1'} />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              ))}
            </ScrollView>
            <TouchableOpacity style={[styles.navyBtn, { marginTop: 10 }]} onPress={() => { setVehDropOpen(false); setGVehDropOpen(false); }}><Text style={styles.navyBtnTxt}>Close</Text></TouchableOpacity>
          </View></View>
        </Modal>

        <Modal visible={gFinishModal} transparent animationType="slide">
          <View style={styles.modalBg}><View style={styles.receiptCard}>
            <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A' }}>{bn ? 'ড্রাইভার রেজিস্ট্রেশন সম্পূর্ণ করুন' : 'Complete Driver Sign Up'}</Text>
            {!!gEmail && <Text style={{ fontSize: 12, color: '#059669', fontWeight: '800', marginTop: 4 }}>{gEmail}</Text>}
            <TextInput style={[styles.input, { marginTop: 10 }]} placeholder={t.fullName} value={gName} onChangeText={setGName} />
            <View style={[styles.phoneRow, { marginBottom: 12 }]}><TouchableOpacity style={styles.flagBox} onPress={() => setCountryModal(true)}><Text style={{ fontSize: 14, fontWeight: '800' }}>{country.flag} {country.code}</Text></TouchableOpacity><TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} placeholder={t.mobilePh} keyboardType="phone-pad" value={gPhone} onChangeText={setGPhone} /></View>
            <TouchableOpacity style={styles.dropdownBox} onPress={() => setGVehDropOpen(true)}><Text style={{ fontWeight: '800', fontSize: 14, color: '#0F172A', flex: 1 }} numberOfLines={1}>{getFullVehicleName(gVehicle)}</Text><Ionicons name="chevron-down" size={20} color="#0F172A" /></TouchableOpacity>
            <TextInput style={styles.input} placeholder={t.platePh} value={gPlate} onChangeText={setGPlate} />
            <TouchableOpacity style={styles.navyBtn} onPress={submitGoogleFinish} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{bn ? 'রেজিস্ট্রেশন সম্পন্ন করুন' : 'Finish Sign Up'}</Text>}</TouchableOpacity>
            <TouchableOpacity style={{ padding: 10, alignItems: 'center' }} onPress={() => setGFinishModal(false)}><Text style={{ fontWeight: '700', color: '#64748b' }}>Cancel</Text></TouchableOpacity>
          </View></View>
        </Modal>

        <Modal visible={countryModal} transparent animationType="slide"><View style={styles.modalBg}><View style={styles.receiptCard}><Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 10 }}>{t.selectCountry}</Text><ScrollView style={{ maxHeight: 300 }}>{COUNTRIES.map((c) => <TouchableOpacity key={c.code} style={{ paddingVertical: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' }} onPress={() => { setCountry(c); setCountryModal(false); }}><Text style={{ fontSize: 16, fontWeight: '700' }}>{c.flag}  {c.name} ({c.code})</Text></TouchableOpacity>)}</ScrollView><TouchableOpacity style={[styles.navyBtn, { marginTop: 10 }]} onPress={() => setCountryModal(false)}><Text style={styles.navyBtnTxt}>Close</Text></TouchableOpacity></View></View></Modal>
        <Modal visible={forgotOpen} transparent animationType="slide"><View style={styles.modalBg}><View style={styles.receiptCard}>
        <Text style={{ fontSize: 20, fontWeight: '800', marginBottom: 10 }}>{t.resetTitle}</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TouchableOpacity onPress={() => { setFMode('WA'); setFSent(false); }} style={{ flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: fMode === 'WA' ? '#059669' : '#E2E8F0', alignItems: 'center' }}><Text style={{ color: fMode === 'WA' ? '#fff' : '#0F172A', fontWeight: '800', fontSize: 12 }}>💬 WhatsApp OTP</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { setFMode('EMAIL'); setFSent(false); }} style={{ flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: fMode === 'EMAIL' ? '#0F172A' : '#E2E8F0', alignItems: 'center' }}><Text style={{ color: fMode === 'EMAIL' ? '#fff' : '#0F172A', fontWeight: '800', fontSize: 12 }}>✉️ Email</Text></TouchableOpacity>
        </View>
        {fMode === 'WA' ? (
          <TextInput style={styles.input} placeholder={t.mobilePh} keyboardType="phone-pad" value={fPhone} onChangeText={setFPhone} />
        ) : (
          <TextInput style={styles.input} placeholder="Email" keyboardType="email-address" autoCapitalize="none" value={fEmail} onChangeText={setFEmail} />
        )}
        {!fSent ? (
          <TouchableOpacity style={styles.navyBtn} onPress={sendForgotCode} disabled={loading}><Text style={styles.navyBtnTxt}>{t.sendCode}</Text></TouchableOpacity>
        ) : (
          <>
            <TextInput style={styles.input} placeholder={t.codePh} keyboardType="number-pad" value={fCode} onChangeText={setFCode} />
            <TextInput style={styles.input} placeholder={t.newPassPh} secureTextEntry value={fNewPass} onChangeText={setFNewPass} />
            <TouchableOpacity style={styles.navyBtn} onPress={submitResetPassword} disabled={loading}><Text style={styles.navyBtnTxt}>{t.resetBtn}</Text></TouchableOpacity>
          </>
        )}
        <TouchableOpacity style={{ padding: 12, alignItems: 'center' }} onPress={() => setForgotOpen(false)}><Text style={{ fontWeight: '700' }}>Close</Text></TouchableOpacity>
      </View></View></Modal>
      </View>
    );
  }
  const dp = user.driverProfile || {}, isVerified = !!dp.is_approved, isDueSuspended = !!dp.due_suspended;
  const destEnabled = pubSettings.enable_driver_destination !== 'false', dailyDestLimit = Number(pubSettings.driver_daily_destination_limit || 2);
  const destRemaining = Math.max(0, dailyDestLimit - Number(dp.pref_dest_used_today || 0));
  const mapStyleUrl = (pubSettings.map_provider === 'BARIKOI' && pubSettings.barikoi_api_key)
    ? `https://map.barikoi.com/styles/osm-liberty/style.json?key=${pubSettings.barikoi_api_key.trim()}` : '';
  const themeBg = nightMode ? '#0F172A' : '#fff', cardBg = nightMode ? '#1E293B' : '#fff', subCardBg = nightMode ? '#1E293B' : '#f8fafc';
  const themeTxt = nightMode ? '#F8FAFC' : '#0F172A', subTxt = nightMode ? '#94A3B8' : '#64748b', bdr = nightMode ? '#334155' : '#e2e8f0';
  const timerTxt = `${String(Math.floor(tripSec / 60)).padStart(2, '0')}:${String(tripSec % 60).padStart(2, '0')}`;
  const graceSec = Number(pubSettings.waiting_grace_min || 3) * 60, waitRate = Number(pubSettings.waiting_per_min_rate || 3.0);
  const curWaitingFee = ((waitSec > graceSec ? Math.floor((waitSec - graceSec) / 60) : 0) * waitRate).toFixed(2);
  const fb = tripReceipt?.meta_json?.fare_breakdown || {};
  const routeFitKey = activeRide ? `ACT_${activeRide.id}_${activeRide.status}_${activeRide.drop_lat}_${activeRide.drop_lng}_${activeStops.length}` : currentOffer ? `OFFER_${currentOffer.id}` : '';
  const offerMeta = currentOffer?.meta_json || {}, activeMeta = activeRide?.meta_json || {};
  const fullVehLbl = (() => {
    if (!dp) return 'Ride';
    const vt = dp.vehicle_type || 'BIKE';
    if (vt === 'CAR' || vt === 'XL') {
      const p = [];
      if (dp.allow_go) p.push('Go');
      if (dp.allow_premium) p.push('Premium');
      if (dp.allow_xl) p.push('XL');
      return p.length ? p.join(' • ') : 'Zoddir Go';
    }
    const clean = getFullVehicleName(vt).replace(/\s*\([^)]*\)/g, '');
    return clean;
  })();
  if (user?.vehicle_key === 'LOCAL_BUS') {
    return (
      <View style={{ flex: 1, backgroundColor: '#0F172A', padding: 24, justifyContent: 'center', alignItems: 'center' }}>
        <StatusBar barStyle="light-content" />
        <View style={{ width: 92, height: 92, borderRadius: 28, backgroundColor: isOnline ? '#10B98122' : '#1E293B', borderWidth: 2, borderColor: isOnline ? '#10B981' : '#334155', alignItems: 'center', justifyContent: 'center', marginBottom: 18 }}>
          <MaterialCommunityIcons name="bus" size={48} color={isOnline ? '#10B981' : '#94A3B8'} />
        </View>
        <Text style={{ color: '#00D2B8', fontSize: 12, fontWeight: '900', letterSpacing: 1.5 }}>ZODDIR BUS GPS TRACKER</Text>
        <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900', textAlign: 'center', marginTop: 6 }}>{user.name || 'Local Bus'}</Text>
        <Text style={{ color: '#94A3B8', fontSize: 13, marginTop: 4 }}>{user.phone}</Text>
        <View style={{ marginTop: 18, paddingHorizontal: 14, paddingVertical: 6, borderRadius: 20, backgroundColor: isOnline ? '#10B98122' : '#E11D4822' }}>
          <Text style={{ color: isOnline ? '#10B981' : '#FB7185', fontWeight: '900', fontSize: 12 }}>
            {isOnline ? `● LIVE ON MAP (${driverLoc.lat.toFixed(4)}, ${driverLoc.lng.toFixed(4)})` : '○ OFFLINE (GPS PAUSED)'}
          </Text>
        </View>
        <TouchableOpacity activeOpacity={0.88} onPress={() => toggleOnline(!isOnline)} style={{ width: '100%', marginTop: 28, backgroundColor: isOnline ? '#E11D48' : '#10B981', paddingVertical: 18, borderRadius: 18, alignItems: 'center', flexDirection: 'row', justifyContent: 'center', gap: 10 }}>
          <Ionicons name={isOnline ? 'power' : 'radio'} size={22} color={isOnline ? '#fff' : '#0F172A'} />
          <Text style={{ color: isOnline ? '#fff' : '#0F172A', fontSize: 17, fontWeight: '900' }}>{isOnline ? 'GO OFFLINE' : 'GO ONLINE (START GPS)'}</Text>
        </TouchableOpacity>
        <TouchableOpacity onPress={async () => { if (isOnline) await toggleOnline(false); clearSession(); }} style={{ marginTop: 26, flexDirection: 'row', alignItems: 'center', gap: 6, padding: 10 }}>
          <Ionicons name="log-out-outline" size={18} color="#94A3B8" />
          <Text style={{ color: '#94A3B8', fontWeight: '800', fontSize: 13 }}>Sign Out</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: themeBg }}>
      <StatusBar barStyle={nightMode ? 'light-content' : 'dark-content'} />

      {tab === 'HOME' && (
        <View style={{ flex: 1 }}>
          {(!isVerified || isDueSuspended) && !activeRide ? (
            <ScrollView style={{ flex: 1, paddingTop: TOP_PAD }} keyboardShouldPersistTaps="handled">
              <View style={{ flexDirection: 'row', justifyContent: 'flex-end', paddingHorizontal: 18 }}><TouchableOpacity style={styles.roundIcon} onPress={() => setMenuScreen('ACCOUNT')}><Ionicons name="settings-outline" size={20} color="#0F172A" /></TouchableOpacity></View>
              <View style={{ padding: 20 }}>
                <Text style={{ fontSize: 28, fontWeight: '900', color: themeTxt }}>{t.cannotOnline}</Text>
                <View style={styles.alertBox}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
                    <Ionicons name="warning" size={22} color="#dc2626" />
                    <View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 16, color: '#0F172A' }}>{isDueSuspended ? (bn ? 'Due সীমা অতিক্রম — আইডি সাসপেন্ড' : 'Due Limit Exceeded (Suspended)') : t.reqAction}</Text><Text style={{ fontSize: 12, color: '#dc2626' }}>{isDueSuspended ? (bn ? `আপনার Due: ৳${Math.abs(Number(wallet.balance || 0)).toFixed(0)}` : `Wallet Due: ৳${Math.abs(Number(wallet.balance || 0)).toFixed(0)}`) : t.resolveFirst}</Text></View>
                  </View>
                  {isDueSuspended ? (
                    <TouchableOpacity style={styles.actionRow} onPress={() => setMenuScreen('PAY_DUE')}><View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15, color: '#e11d48' }}>Pay Due to Zoddir</Text><Text style={{ fontSize: 12, color: '#64748b' }}>Min ৳{pubSettings.min_due_reactivate_pay || 500} to auto-reactivate</Text></View><Ionicons name="chevron-forward" size={20} color="#e11d48" /></TouchableOpacity>
                  ) : (
                    <TouchableOpacity style={styles.actionRow} onPress={() => setMenuScreen('DOCUMENTS')}><View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 15, color: '#0F172A' }}>{dp.verification_status === 'REJECTED' ? `${t.docsRejected}: ${dp.rejection_reason || ''}` : t.docsPending}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{t.uploadDocsHint}</Text></View><Ionicons name="chevron-forward" size={20} color="#0F172A" /></TouchableOpacity>
                  )}
                </View>
                <TouchableOpacity style={styles.grayPill} onPress={() => { refreshProfile(); loadWallet(); }}><Ionicons name="refresh" size={16} color="#0F172A" /><Text style={{ fontWeight: '800', color: '#0F172A' }}>{t.refreshStatus}</Text></TouchableOpacity>
              </View>
              <View style={{ height: 220, marginHorizontal: 16, borderRadius: 20, overflow: 'hidden', marginBottom: 20 }}><DriverMap driverLoc={driverLoc} dark={nightMode} mapStyleUrl={mapStyleUrl} /></View>
            </ScrollView>
          ) : (
            <View style={{ flex: 1 }}>
              <DriverMap
                driverLoc={driverLoc}
                pickup={activeRide ? { lat: activeRide.pickup_lat, lng: activeRide.pickup_lng } : currentOffer ? { lat: currentOffer.pickup_lat, lng: currentOffer.pickup_lng } : null}
                drop={activeRide ? { lat: activeRide.drop_lat, lng: activeRide.drop_lng } : currentOffer ? { lat: currentOffer.drop_lat, lng: currentOffer.drop_lng } : null}
                stops={activeRide ? activeStops : currentOffer ? offerStops : []}
                routeCoords={routeCoords} routeFitKey={routeFitKey} surgeZones={surgeZones} isOnline={isOnline} recenterCount={recenterCount} dark={nightMode} mapStyleUrl={mapStyleUrl}
                onSurgeTap={(z) => showToast(`${z.name} Surge`, `Inner: ${z.mult_1}x | Outer: ${z.mult_2}x`, 'flash')}
              />

              {toast && <View style={[styles.customToast, { top: TOP_PAD + 54 }]}><View style={styles.toastIconCircle}><Ionicons name={toast.iconName} size={20} color="#0F172A" /></View><View style={{ flex: 1 }}><Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>{toast.title}</Text><Text style={{ color: '#cbd5e1', fontSize: 11 }}>{toast.msg}</Text></View></View>}

              <View style={[styles.mapFloating, { top: TOP_PAD }]}>
                <TouchableOpacity style={styles.roundIcon} onPress={() => setMenuScreen('PROFILE')}>{user.avatar_url ? <Image source={{ uri: user.avatar_url }} style={{ width: 38, height: 38, borderRadius: 19 }} /> : <Ionicons name="person" size={20} color="#0F172A" />}</TouchableOpacity>
                <TouchableOpacity style={styles.earnBadge} onPress={() => setMenuScreen('WALLET')}><Text style={{ color: '#00D2B8', fontSize: 10, fontWeight: '800' }}>{bn ? 'আজ' : 'Today'}</Text><Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 15 }}>৳ {wallet.today_earned || '0.00'}</Text>{Number(wallet.balance) < 0 && <View style={styles.dueDot} />}</TouchableOpacity>
                <View style={{ flexDirection: 'row', gap: 6 }}><TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#0F172A' }]} onPress={() => setSsModal('SAFETY')}><Ionicons name="shield-checkmark" size={20} color={isTripRecording ? '#fb7185' : '#00D2B8'} /></TouchableOpacity><TouchableOpacity style={styles.roundIcon} onPress={() => setRecenterCount((c) => c + 1)}><Ionicons name="locate" size={22} color="#0F172A" /></TouchableOpacity></View>
              </View>

              {peakHour && !activeRide && !currentOffer && <View style={[styles.peakFloating, { top: TOP_PAD + 52 }]}><Ionicons name="flame" size={14} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{peakHour.title}: {peakHour.multiplier}x</Text></View>}

              {destEnabled && !activeRide && !currentOffer && (
                <TouchableOpacity activeOpacity={0.85} style={dp.pref_dest_active ? styles.destPillActive : styles.destPillIdle} onPress={() => { if (dp.pref_dest_active) setDestRemoveModal(true); else { setSelectedDest(null); setDestQuery(''); setDestResults([]); setDestModal(true); } }}>
                  <View style={[styles.destIconBadge, dp.pref_dest_active && { backgroundColor: '#A3E635' }]}><MaterialCommunityIcons name={dp.pref_dest_active ? 'target' : 'crosshairs-gps'} size={15} color="#0F172A" /></View>
                  <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }} numberOfLines={1}>{dp.pref_dest_active ? `Active • ${dp.pref_dest_address}` : (bn ? 'গন্তব্য সেট' : 'Set Destination')}</Text>
                  <View style={[styles.destCountChip, dp.pref_dest_active && { backgroundColor: 'rgba(0,0,0,0.35)' }]}>{dp.pref_dest_active ? <Ionicons name="close" size={14} color="#fff" /> : <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 10 }}>{destRemaining}/{dailyDestLimit}</Text>}</View>
                </TouchableOpacity>
              )}

              <View style={[styles.homeSheet, { backgroundColor: themeBg, paddingBottom: Math.max(insets.bottom + 12, 18) }]}>
                {currentOffer ? (
                  <View style={styles.offerCard}>
                    <View style={styles.offerTopRow}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', flex: 1 }}>
                        <View style={styles.offerSvcPill}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{getFullVehicleName(currentOffer.vehicle_type)}</Text></View>
                        {currentOffer.is_bidding && <View style={{ backgroundColor: '#F59E0B', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 11 }}>BID REQUEST</Text></View>}
                        {currentOffer.is_destination_match && <View style={{ backgroundColor: '#16A34A', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }}><Text style={{ color: '#fff', fontWeight: '900', fontSize: 11 }}>Dest Match</Text></View>}
                      </View>
                      <TouchableOpacity style={styles.offerCloseBtn} onPress={() => declineRide(currentOffer.id)}><Ionicons name="close" size={20} color="#CBD5E1" /></TouchableOpacity>
                    </View>
                    <Text style={styles.offerFare}>Est. ৳ {currentOffer.estimated_fare} BDT</Text>
                    <View style={styles.offerMetaRow}><PaymentLogo method={currentOffer.payment_method} size={22} /><Text style={{ color: '#94A3B8', fontSize: 12, fontWeight: '700', flex: 1 }}>{currentOffer.rider_name || 'Rider'} • ★ {currentOffer.rider_rating || '4.9'} {Number(offerMeta.addons_cost) > 0 ? `• +৳${offerMeta.addons_cost} Add-ons` : ''}</Text></View>
                    {(offerMeta.addons?.length > 0 || offerMeta.hospital_name || offerMeta.goods_type || offerMeta.helpers > 0) && (
                      <View style={{ backgroundColor: '#0F172A', borderWidth: 1, borderColor: '#334155', padding: 8, borderRadius: 10, marginTop: 6 }}>
                        {offerMeta.hospital_name ? <Text style={{ color: '#fb7185', fontSize: 11, fontWeight: '800' }}>Hospital: {offerMeta.hospital_name}</Text> : null}
                        {offerMeta.addons?.length > 0 ? <Text style={{ color: '#00D2B8', fontSize: 11, fontWeight: '800' }}>Add-ons: {offerMeta.addons.join(', ')}</Text> : null}
                        {offerMeta.goods_type ? <Text style={{ color: '#A3E635', fontSize: 11, fontWeight: '800' }}>Goods: {offerMeta.goods_type} {offerMeta.helpers > 0 ? `• Labor: ${offerMeta.helpers} (Fl: ${offerMeta.pickup_floor || 0}→${offerMeta.drop_floor || 0}, Lift: ${offerMeta.elevator_available ? 'Yes' : 'No'})` : ''}</Text> : null}
                      </View>
                    )}
                    <View style={styles.offerRouteBox}>
                      <ScrollView style={{ maxHeight: 75 }} showsVerticalScrollIndicator={false}>
                        <View style={styles.routeIconRow}><View style={styles.dotTeal} /><View style={{ flex: 1 }}><Text style={{ color: '#00D2B8', fontSize: 11, fontWeight: '800' }}>{formatOfferAway(currentOffer, driverLoc)}</Text><Text style={{ color: '#FFFFFF', fontSize: 13, fontWeight: '700' }} numberOfLines={2}>Pickup: {currentOffer.pickup_address}</Text></View></View>
                        {offerStops.map((st, idx) => <View key={idx} style={styles.routeIconRow}><View style={[styles.stopBadgeSmall, { backgroundColor: '#00D2B8' }]}><Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900' }}>{idx + 1}</Text></View><Text style={{ color: '#A3E635', fontSize: 12, flex: 1 }} numberOfLines={1}>{st.address}</Text></View>)}
                        <View style={[styles.routeIconRow, { marginTop: 6 }]}><View style={[styles.sqNavy, { backgroundColor: '#A3E635' }]} /><Text style={{ color: '#E2E8F0', fontSize: 13, fontWeight: '700', flex: 1 }} numberOfLines={2}>Dropoff: {currentOffer.drop_address}</Text></View>
                      </ScrollView>
                    </View>
                    <View style={{ height: 4, backgroundColor: '#1E293B', borderRadius: 4, overflow: 'hidden', marginBottom: 10 }}><View style={{ height: 4, backgroundColor: '#A3E635', width: `${Math.min(100, (offerSec / (currentOffer.is_bidding ? 45 : 10)) * 100)}%` }} /></View>
                    {currentOffer.is_bidding ? (
                      <View style={{ gap: 8 }}>
                        <View style={{ flexDirection: 'row', gap: 8 }}><TextInput style={[styles.input, { flex: 1, marginBottom: 0, backgroundColor: '#1E293B', color: '#fff', fontWeight: '900' }]} placeholder="Bid ৳" placeholderTextColor="#64748b" keyboardType="numeric" value={bidAmount} onChangeText={setBidAmount} /><TextInput style={[styles.input, { flex: 1.4, marginBottom: 0, backgroundColor: '#1E293B', color: '#fff' }]} placeholder="Note (Optional)" placeholderTextColor="#64748b" value={bidNote} onChangeText={setBidNote} /></View>
                        <View style={{ flexDirection: 'row', gap: 8 }}><TouchableOpacity style={[styles.offerAcceptBtn, { flex: 1.2, backgroundColor: '#F59E0B', borderColor: '#F59E0B' }]} onPress={() => submitBid(currentOffer.id)}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 14 }}>Send Bid ({offerSec}s)</Text></TouchableOpacity><TouchableOpacity style={[styles.offerAcceptBtn, { flex: 1 }]} onPress={() => acceptRide(currentOffer.id)}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 13 }}>Direct ৳{currentOffer.estimated_fare}</Text></TouchableOpacity></View>
                      </View>
                    ) : (
                      <TouchableOpacity style={styles.offerAcceptBtn} onPress={() => acceptRide(currentOffer.id)}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>ACCEPT ({offerSec}s)</Text></TouchableOpacity>
                    )}
                  </View>
                ) : activeRide ? (
                  <ScrollView style={{ maxHeight: queuedRide ? 340 : 310 }} showsVerticalScrollIndicator={false} nestedScrollEnabled>
                    <View style={{ gap: 10 }}>
                      <View style={styles.stepRow}>{[{ s: 'ACCEPTED', lbl: '1. Pickup' }, { s: 'ARRIVED', lbl: '2. Arrived' }, { s: 'STARTED', lbl: '3. On Trip' }].map((st) => { const cur = activeRide.status === st.s; return <View key={st.s} style={[styles.stepPill, { backgroundColor: cur ? '#0F172A' : subCardBg }]}><Text style={{ fontSize: 11, fontWeight: '800', color: cur ? '#00D2B8' : subTxt }}>{st.lbl}</Text></View>; })}</View>
                      {activeRide.status === 'ARRIVED' && <View style={styles.waitTimerBar}><View><Text style={{ color: '#A3E635', fontWeight: '800', fontSize: 12 }}>{waitSec <= graceSec ? `Free Waiting (${Math.floor((graceSec - waitSec) / 60)}m left)` : `Waiting Fee: +৳${curWaitingFee}`}</Text></View><Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>{String(Math.floor(waitSec / 60)).padStart(2, '0')}:{String(waitSec % 60).padStart(2, '0')}</Text></View>}
                      {activeRide.status === 'STARTED' && <View style={styles.liveTimerBar}><Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 12 }}>{isTripRecording ? 'REC • ' : ''}{getFullVehicleName(activeRide.vehicle_type)}</Text><Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 16 }}>{timerTxt}</Text></View>}
                      {activeRide.is_bidding && (
                        <View style={{ backgroundColor: '#0F172A', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: activeRide.fare_proposal_status === 'ROUTE_CHANGED' ? '#F59E0B' : '#334155', gap: 6 }}>
                          <Text style={{ color: '#A3E635', fontWeight: '800', fontSize: 11 }}>{activeRide.fare_proposal_status === 'ROUTE_CHANGED' ? 'Rider updated route/stops! Propose updated fare:' : activeRide.fare_proposal_status === 'PENDING' ? `Proposed ৳${activeRide.proposed_fare} (Waiting Rider)` : 'Need to update Bidding Fare?'}</Text>
                          <View style={{ flexDirection: 'row', gap: 8 }}><TextInput style={[styles.input, { flex: 1, marginBottom: 0, paddingVertical: 8, backgroundColor: '#1E293B', color: '#fff' }]} placeholder="New Fare ৳" placeholderTextColor="#64748b" keyboardType="numeric" value={proposeAmt} onChangeText={setProposeAmt} /><TouchableOpacity style={{ backgroundColor: '#00D2B8', paddingHorizontal: 14, borderRadius: 10, justifyContent: 'center' }} onPress={proposeUpdatedFare}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>Send Fare</Text></TouchableOpacity></View>
                        </View>
                      )}
                      <View style={[styles.riderStrip, { backgroundColor: subCardBg, borderColor: bdr }]}>
                        <View style={{ flex: 1 }}>
                          <Text style={{ fontWeight: '800', fontSize: 16, color: themeTxt }}>{activeRide.rider_name || 'Rider'} • {getFullVehicleName(activeRide.vehicle_type)}</Text>
                          {(activeMeta.hospital_name || activeMeta.addons?.length > 0 || activeMeta.goods_type || Number(activeMeta.addons_cost) > 0) && <Text style={{ fontSize: 11, color: '#10b981', fontWeight: '800', marginTop: 2 }}>{activeMeta.hospital_name ? `${activeMeta.hospital_name} ` : ''}{activeMeta.addons?.length ? `+ ${activeMeta.addons.join(', ')} ` : ''}{activeMeta.goods_type ? `${activeMeta.goods_type} (Labor: ${activeMeta.helpers || 0}, Lift: ${activeMeta.elevator_available ? 'Yes' : 'No'}) ` : ''}{Number(activeMeta.addons_cost) > 0 ? `[+৳${activeMeta.addons_cost}]` : ''}</Text>}
                          <View style={styles.routeIconRow}><View style={styles.dotTeal} /><Text style={{ fontSize: 12, color: '#10b981', fontWeight: '700', flex: 1 }} numberOfLines={2}>Pickup: {activeRide.pickup_address}</Text></View>
                          {activeStops.map((st, idx) => <View key={idx} style={styles.routeIconRow}><View style={styles.stopBadgeSmall}><Text style={{ color: '#A3E635', fontSize: 9, fontWeight: '900' }}>{idx + 1}</Text></View><Text style={{ fontSize: 12, color: themeTxt, fontWeight: '700', flex: 1 }} numberOfLines={1}>{st.address}</Text></View>)}
                          <View style={styles.routeIconRow}><View style={styles.sqNavy} /><Text style={{ fontSize: 12, color: themeTxt, fontWeight: '800', flex: 1 }} numberOfLines={2}>Drop: {activeRide.drop_address}</Text></View>
                          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 }}><PaymentLogo method={activeRide.payment_method} size={22} /><Text style={{ fontSize: 14, fontWeight: '900', color: '#10b981' }}>৳{Number(activeRide.final_fare) > 0 ? activeRide.final_fare : activeRide.estimated_fare}</Text></View>
                        </View>
                        </View>

              {/* Uber-Style Horizontal Action Bar */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <TouchableOpacity onPress={() => setCommModal({ visible: true, mode: 'CHAT' })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#00D2B818', paddingHorizontal: 14, paddingVertical: 11, borderRadius: 22, borderWidth: 1, borderColor: '#00D2B8' }}>
                  <Ionicons name="chatbubble-ellipses" size={18} color="#00D2B8" />
                  <Text style={{ color: themeTxt, fontWeight: '800', fontSize: 13 }}>{bn ? 'যাত্রীকে মেসেজ...' : 'Message rider...'}</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#6366F1' }]} onPress={() => setCommModal({ visible: true, mode: 'CALL' })}>
                  <Ionicons name="call" size={18} color="#FFFFFF" />
                </TouchableOpacity>
                <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#A3E635' }]} onPress={() => Linking.openURL(`tel:${activeRide.rider_phone}`)}>
                  <Ionicons name="call" size={18} color="#0F172A" />
                </TouchableOpacity>
                <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#0F172A' }]} onPress={() => openGoogleMapsNav()}>
                  <Ionicons name="navigate" size={18} color="#00D2B8" />
                </TouchableOpacity>
              </View>
                      {activeRide.status === 'ACCEPTED' && (
              <View style={{ gap: 8 }}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <TouchableOpacity style={[styles.tealGoBtn, { flex: 1, backgroundColor: '#0F172A', height: 48, borderRadius: 14 }]} onPress={markArrived} activeOpacity={0.8}>
                    <Ionicons name="location" size={18} color="#A3E635" />
                    <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 14 }}>{bn ? 'আমি পৌঁছেছি' : "I've Arrived"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity style={[styles.tealGoBtn, { flex: 1, height: 48, borderRadius: 14 }]} onPress={() => { setLoading(false); setPinModal(true); }} activeOpacity={0.8}>
                    <Ionicons name="key" size={18} color="#0F172A" />
                    <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 14 }}>{t.startTrip} (PIN)</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity style={[styles.cancelRedBtn, { width: '100%', height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }]} onPress={() => { setLoading(false); setDriverCancelModal(true); }} activeOpacity={0.8}>
                  <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 13 }}>{bn ? 'ট্রিপ বাতিল করুন' : 'Cancel Trip'}</Text>
                </TouchableOpacity>
              </View>
            )}
            {activeRide.status === 'ARRIVED' && (
              <View style={{ gap: 8 }}>
                <TouchableOpacity style={[styles.tealGoBtn, { width: '100%', height: 48, borderRadius: 14 }]} onPress={() => { setLoading(false); setPinModal(true); }} activeOpacity={0.8}>
                  <Ionicons name="key" size={20} color="#0F172A" />
                  <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>{t.startTrip} (PIN)</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[styles.cancelRedBtn, { width: '100%', height: 38, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }]} onPress={() => { setLoading(false); setDriverCancelModal(true); }} activeOpacity={0.8}>
                  <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 13 }}>{bn ? 'ট্রিপ বাতিল করুন' : 'Cancel Trip'}</Text>
                </TouchableOpacity>
              </View>
            )}
                      {activeRide.status === 'STARTED' && <SlideToComplete label={bn ? 'স্লাইড করে ট্রিপ শেষ করুন >>' : 'Slide to Complete Trip >>'} onComplete={completeRide} />}
                      {queuedRide && (
              <View style={styles.queuedCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View style={{ flex: 1, paddingRight: 8 }}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15 }}>Next Queued: {queuedRide.rider_name} • ৳{queuedRide.estimated_fare}</Text>
                    <Text style={{ color: '#00D2B8', fontSize: 12 }} numberOfLines={1}>{queuedRide.pickup_address} - {queuedRide.drop_address}</Text>
                  </View>
                  <View style={{ flexDirection: 'row', gap: 6 }}>
                    {!!queuedRide.rider_phone && (
                      <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#A3E635' }]} onPress={() => Linking.openURL(`tel:${queuedRide.rider_phone}`)}>
                        <Ionicons name="call" size={18} color="#0F172A" />
                      </TouchableOpacity>
                    )}
                    <TouchableOpacity style={[styles.roundIcon, { backgroundColor: '#00D2B8', borderWidth: 1.5, borderColor: '#FFFFFF' }]} onPress={() => openGoogleMapsNav(queuedRide.pickup_lat, queuedRide.pickup_lng)}>
  <Ionicons name="navigate" size={18} color="#0F172A" />
</TouchableOpacity>
                  </View>
                </View>
                <TouchableOpacity style={[styles.cancelRedBtn, { marginTop: 10 }]} onPress={() => driverCancelTrip('Driver cancelled queued trip', queuedRide.id)}>
                  <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 12 }}>Cancel Queued Trip</Text>
                </TouchableOpacity>
              </View>
            )}
                    </View>
                  </ScrollView>
                ) : !isOnline ? (
                  <View style={{ gap: 12 }}><Text style={{ fontSize: 20, fontWeight: '800', color: themeTxt }}>{t.opportunities}</Text><Text style={{ fontSize: 13, fontWeight: '700', color: subTxt }}>{t.peakHours}</Text><TouchableOpacity style={styles.tealGoBtn} onPress={() => toggleOnline(true)}><MaterialCommunityIcons name="steering" size={22} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 16 }}>{t.goOnline}</Text></TouchableOpacity></View>
                ) : (
                  <View style={{ gap: 10 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}><View style={styles.tealDot} /><Text style={{ fontWeight: '800', fontSize: 13, color: '#10b981' }} numberOfLines={1}>Online ({fullVehLbl})</Text></View><TouchableOpacity style={styles.offlineBtnPremium} onPress={() => toggleOnline(false)}><Ionicons name="power" size={14} color="#fff" /><Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }}>{t.goOffline}</Text></TouchableOpacity></View>
                    <OnlineScanner title={t.scanning} sub={dp.pref_dest_active ? `Dest Mode: ${dp.pref_dest_address}` : t.scanSub} />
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
            <View key={q.id} style={[styles.oppCard, { backgroundColor: cardBg, borderColor: bdr }]}>
              <View style={{ flex: 1 }}>
                <View style={styles.questTopBadges}>
                  <View style={styles.questBadgePill}><MaterialCommunityIcons name={q.repeat_mode === 'AUTO_REFRESH' ? 'autorenew' : 'calendar-clock'} size={13} color="#00D2B8" /><Text style={{ fontSize: 11, color: '#0F172A', fontWeight: '800' }}>{q.repeat_mode === 'AUTO_REFRESH' ? `Every ${q.duration_days || 1}d` : `${q.duration_days || 1}-Day`}</Text></View>
                  <View style={[styles.questBadgePill, { backgroundColor: '#0F172A' }]}><Ionicons name="location-sharp" size={12} color="#A3E635" /><Text style={{ fontSize: 11, color: '#FFFFFF', fontWeight: '800' }}>{q.district_name || 'ALL'}</Text></View>
                  {q.target_vehicle_type && q.target_vehicle_type !== 'ALL' && <View style={[styles.questBadgePill, { backgroundColor: '#00D2B8' }]}><Text style={{ fontSize: 10, color: '#0F172A', fontWeight: '900' }}>{getFullVehicleName(q.target_vehicle_type)}</Text></View>}
                </View>
                <Text style={{ fontSize: 17, fontWeight: '900', marginTop: 6, color: themeTxt }}>{q.title}</Text>
                <Text style={{ fontSize: 13, color: '#10b981', fontWeight: '800', marginTop: 4 }}>Bonus: ৳{q.bonus_amount} • {q.completed_trips}/{q.target_trips} trips {q.is_claimed ? '• Claimed' : ''}</Text>
              </View>
              <View style={[styles.questTrophyBox, q.is_claimed && { borderColor: '#10B981', backgroundColor: '#ECFDF5' }]}><MaterialCommunityIcons name={q.is_claimed ? 'check-decagram' : 'trophy-award'} size={28} color={q.is_claimed ? '#059669' : '#F59E0B'} /></View>
            </View>
          ))}
          {quests.length === 0 && <Text style={{ color: subTxt }}>No active quests right now.</Text>}
        </ScrollView>
      )}

      {tab === 'EARNINGS' && (
        <ScrollView style={{ flex: 1, padding: 18, paddingTop: TOP_PAD }}>
          <Text style={[styles.h1, { color: themeTxt }]}>{t.earnings}</Text>
          <Text style={{ fontSize: 13, color: subTxt }}>{t.totalEarnings}</Text>
          <Text style={{ fontSize: 38, fontWeight: '900', color: '#00D2B8', marginVertical: 4 }}>{wallet.total_earned}৳</Text>
          <View style={[styles.earnStats, { borderColor: bdr }]}>
            <View style={[styles.earnRow, { borderColor: bdr }]}><Text style={{ color: subTxt }}>{bn ? 'আজকের আয়' : "Today's Earning"}</Text><Text style={{ fontWeight: '800', color: '#10b981' }}>{wallet.today_earned || 0}৳</Text></View>
            <View style={[styles.earnRow, { borderColor: bdr }]}><Text style={{ color: subTxt }}>{t.trips}</Text><Text style={{ fontWeight: '800', color: themeTxt }}>{txns.length}</Text></View>
            <View style={[styles.earnRow, { borderColor: bdr }]}><Text style={{ color: subTxt }}>{t.totalWithdrawn}</Text><Text style={{ fontWeight: '800', color: themeTxt }}>{wallet.total_withdrawn}৳</Text></View>
          </View>
          <TouchableOpacity style={[styles.grayPill, { backgroundColor: cardBg, borderWidth: 1, borderColor: bdr }]} onPress={() => setMenuScreen('EARNINGS_DETAIL')}><Ionicons name="bar-chart" size={16} color={themeTxt} /><Text style={{ fontWeight: '800', color: themeTxt }}>{t.viewDetails}</Text></TouchableOpacity>
          <View style={styles.walletDarkCard}>
            <Text style={{ color: '#00D2B8', fontSize: 13, fontWeight: '700' }}>{t.walletBal}</Text>
            <Text style={{ fontSize: 34, fontWeight: '900', color: Number(wallet.balance) < 0 ? '#fb7185' : '#A3E635', marginVertical: 4 }}>{wallet.balance}৳</Text>
            <TouchableOpacity style={[styles.grayPill, { backgroundColor: Number(wallet.balance) < 0 ? '#e11d48' : '#00D2B8' }]} onPress={() => setMenuScreen(Number(wallet.balance) < 0 ? 'PAY_DUE' : 'WALLET')}>
              <Ionicons name="flash" size={16} color={Number(wallet.balance) < 0 ? '#fff' : '#0F172A'} /><Text style={{ fontWeight: '900', color: Number(wallet.balance) < 0 ? '#fff' : '#0F172A' }}>{Number(wallet.balance) < 0 ? 'Pay Due to Zoddir (bKash/Nagad/Bank)' : t.cashOut}</Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      )}

      {tab === 'INBOX' && (
        <ScrollView style={{ flex: 1, padding: 18, paddingTop: TOP_PAD }}>
          <Text style={[styles.h1, { color: themeTxt }]}>{t.inbox}</Text>
          <TouchableOpacity style={[styles.inboxRow, { borderColor: bdr }]} onPress={() => setSsModal('SUPPORT')}><View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15, color: '#00D2B8' }}>Contact Zoddir Support</Text><Text style={{ fontSize: 12, color: subTxt }}>Chat, send voice, files or call Admin</Text></View><Ionicons name="chevron-forward" size={20} color="#00D2B8" /></TouchableOpacity>
          <TouchableOpacity style={[styles.inboxRow, { borderColor: bdr }]} onPress={() => setMenuScreen('DOCUMENTS')}><View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 15, color: themeTxt }}>{isVerified ? 'Account Verified' : t.docsPending}</Text><Text style={{ fontSize: 12, color: subTxt }}>{isVerified ? 'Ready for Zoddir rides' : t.uploadDocsHint}</Text></View><Ionicons name={isVerified ? 'checkmark-circle' : 'alert-circle'} size={22} color={isVerified ? '#00D2B8' : '#f59e0b'} /></TouchableOpacity>
          {txns.slice(0, 8).map((tx) => <View key={tx.id} style={[styles.inboxRow, { borderColor: bdr }]}><View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 14, color: themeTxt }}>{tx.description}</Text><Text style={{ fontSize: 12, color: subTxt }}>{tx.amount}৳ • Bal: {tx.balance_after}৳</Text></View></View>)}
        </ScrollView>
      )}

      {tab === 'MENU' && (
        <ScrollView style={{ flex: 1, padding: 20, paddingTop: TOP_PAD }}>
          <TouchableOpacity style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 24 }} onPress={() => setMenuScreen('PROFILE')}>
            {user.avatar_url ? <Image source={{ uri: user.avatar_url }} style={{ width: 62, height: 62, borderRadius: 31, borderWidth: 2, borderColor: '#00D2B8' }} /> : <View style={{ width: 62, height: 62, borderRadius: 31, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#00D2B8' }}><Ionicons name="person" size={28} color="#00D2B8" /></View>}
            <View style={{ flex: 1 }}><Text style={{ fontSize: 22, fontWeight: '800', color: themeTxt }}>{user.name}</Text><Text style={{ fontSize: 12, color: '#00D2B8', fontWeight: '800' }}>{fullVehLbl} • ★ {dp.rating || '5.00'}</Text></View>
          </TouchableOpacity>
          {[
            { lbl: t.referEarn, fn: () => setMenuScreen('REFER') },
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
        {[{ k: 'HOME', lbl: t.home, icon: 'home' }, { k: 'EXPLORE', lbl: t.explore, icon: 'compass', fn: loadQuests }, { k: 'EARNINGS', lbl: t.earnings, icon: 'cash', fn: loadWallet }, { k: 'INBOX', lbl: t.inbox, icon: 'mail', badge: !isVerified ? 1 : txns.length }, { k: 'MENU', lbl: t.menu, icon: 'menu' }].map((item) => {
          const active = tab === item.k;
          return (
            <TouchableOpacity key={item.k} style={styles.navItem} onPress={() => { setTab(item.k); if (item.fn) item.fn(); }}>
              <View><Ionicons name={active ? item.icon : `${item.icon}-outline`} size={22} color={active ? '#00D2B8' : '#94a3b8'} />{item.badge > 0 && <View style={styles.navBadge}><Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900' }}>{item.badge}</Text></View>}</View>
              <Text style={{ fontSize: 10, fontWeight: active ? '800' : '600', color: active ? '#00D2B8' : '#94a3b8', marginTop: 2 }}>{item.lbl}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Modal visible={destModal} animationType="slide" onRequestClose={() => setDestModal(false)}>
        <View style={{ flex: 1, backgroundColor: '#fff', paddingTop: TOP_PAD, paddingBottom: BOT_PAD }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 18, paddingBottom: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' }}><TouchableOpacity onPress={() => setDestModal(false)}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity><Text style={{ fontSize: 19, fontWeight: '900', color: '#0F172A' }}>{bn ? 'গন্তব্যস্থল সিলেক্ট করুন' : 'Select Destination'}</Text></View>
          <View style={{ padding: 16 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#f1f5f9', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14 }}><Ionicons name="search" size={20} color="#64748b" /><TextInput style={{ flex: 1, fontSize: 15, color: '#0F172A' }} placeholder={bn ? 'গন্তব্যস্থল খুঁজুন' : 'Search destination...'} value={destQuery} onChangeText={searchDestPlaces} /></View></View>
          <ScrollView style={{ flex: 1, paddingHorizontal: 18 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">{destSearching && <ActivityIndicator color="#00D2B8" style={{ marginVertical: 10 }} />}{(destQuery.trim().length >= 2 ? destResults : POPULAR_DESTS).map((item, idx) => <TouchableOpacity key={idx} style={styles.destRow} onPress={() => setSelectedDest(item)}><Ionicons name="location" size={20} color="#64748b" /><View style={{ flex: 1 }}><Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>{item.name}</Text><Text style={{ fontSize: 12, color: '#64748b' }} numberOfLines={1}>{item.subtitle}</Text></View><Ionicons name={selectedDest?.name === item.name ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={selectedDest?.name === item.name ? '#16A34A' : '#cbd5e1'} /></TouchableOpacity>)}</ScrollView>
          <View style={{ padding: 16, borderTopWidth: 1, borderColor: '#f1f5f9' }}><TouchableOpacity style={[styles.destSetBtn, (destRemaining <= 0 || !selectedDest) && { opacity: 0.5 }]} disabled={destRemaining <= 0 || !selectedDest || loading} onPress={savePreferredDestination}>{loading ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '900', fontSize: 15 }}>{bn ? 'গন্তব্যস্থল সেট করুন' : 'Set Preferred Destination'}</Text>}</TouchableOpacity></View>
        </View>
      </Modal>

      <Modal visible={!!destConfirmPopup} transparent animationType="fade"><View style={styles.modalBg}><View style={[styles.receiptCard, { alignItems: 'center', padding: 24 }]}><View style={styles.destIconBig}><MaterialCommunityIcons name="target" size={28} color="#fff" /></View><Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A', textAlign: 'center', marginTop: 14 }}>Destination set: "{destConfirmPopup}"</Text><TouchableOpacity style={[styles.navyBtn, { width: '100%', marginTop: 18 }]} onPress={() => setDestConfirmPopup('')}><Text style={styles.navyBtnTxt}>Got It</Text></TouchableOpacity></View></View></Modal>
      <Modal visible={destRemoveModal} transparent animationType="fade"><View style={styles.modalBg}><View style={[styles.receiptCard, { alignItems: 'center', padding: 24 }]}><Text style={{ fontSize: 16, fontWeight: '800', textAlign: 'center' }}>Remove "{dp.pref_dest_address}"?</Text><View style={{ flexDirection: 'row', gap: 12, marginTop: 20, width: '100%' }}><TouchableOpacity style={[styles.grayPill, { flex: 1, marginTop: 0 }]} onPress={() => setDestRemoveModal(false)}><Text style={{ fontWeight: '800' }}>No</Text></TouchableOpacity><TouchableOpacity style={[styles.navyBtn, { flex: 1, marginTop: 0 }]} onPress={clearPreferredDestination}><Text style={styles.navyBtnTxt}>Yes</Text></TouchableOpacity></View></View></View></Modal>
      <Modal visible={driverCancelModal} transparent animationType="slide" onRequestClose={() => setDriverCancelModal(false)}><View style={styles.modalBg}><View style={styles.receiptCard}><Text style={{ fontSize: 19, fontWeight: '900', marginBottom: 10 }}>Why cancel?</Text>{['Rider not responding', 'Too far / Heavy traffic', 'Vehicle problem', 'Other'].map((r) => <TouchableOpacity key={r} style={{ paddingVertical: 14, borderBottomWidth: 1, borderColor: '#f1f5f9' }} onPress={() => driverCancelTrip(r)}><Text style={{ fontSize: 15, fontWeight: '700', color: '#e11d48' }}>{r}</Text></TouchableOpacity>)}<TouchableOpacity style={[styles.navyBtn, { marginTop: 12 }]} onPress={() => setDriverCancelModal(false)}><Text style={styles.navyBtnTxt}>Keep Trip</Text></TouchableOpacity></View></View></Modal>
      <Modal visible={pinModal} transparent animationType="slide"><View style={styles.modalBg}><View style={styles.receiptCard}><Text style={{ fontSize: 20, fontWeight: '900', textAlign: 'center' }}>{t.enterPinTitle}</Text><Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center', marginTop: 4, marginBottom: 14 }}>{t.enterPinSub}</Text><TextInput style={[styles.input, { textAlign: 'center', fontSize: 26, fontWeight: '900', letterSpacing: 10 }]} placeholder="••••" maxLength={4} keyboardType="number-pad" value={riderPinInput} onChangeText={setRiderPinInput} /><TouchableOpacity style={styles.navyBtn} onPress={verifyPinAndStart} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{t.verifyStartBtn}</Text>}</TouchableOpacity><TouchableOpacity style={{ padding: 12, alignItems: 'center' }} onPress={() => setPinModal(false)}><Text style={{ fontWeight: '700' }}>Cancel</Text></TouchableOpacity></View></View></Modal>
      <Modal visible={!!pendingPayRide} transparent animationType="slide" onRequestClose={() => {}}><View style={styles.modalBg}><View style={styles.receiptCard}><View style={{ alignItems: 'center', gap: 8 }}><PaymentLogo method={pendingPayRide?.payment_method} size={52} /><Text style={{ fontSize: 20, fontWeight: '900', textAlign: 'center' }}>Confirm Digital Payment</Text><Text style={{ fontSize: 34, fontWeight: '900', color: '#00D2B8' }}>BDT {pendingPayRide?.final_fare}</Text></View><TouchableOpacity style={[styles.tealGoBtn, { marginTop: 18 }]} onPress={confirmDigitalPaymentReceived} disabled={loading}>{loading ? <ActivityIndicator color="#0F172A" /> : <Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 15 }}>Confirm Payment Received</Text>}</TouchableOpacity></View></View></Modal>

      <Modal visible={!!tripReceipt} transparent animationType="fade">
        <View style={styles.modalBg}><View style={[styles.receiptCard, { maxHeight: '90%' }]}><ScrollView showsVerticalScrollIndicator={false}>
          <View style={{ alignItems: 'center', marginBottom: 10 }}><View style={styles.receiptBadge}><Ionicons name="checkmark-done" size={32} color="#0F172A" /></View><Text style={{ fontSize: 22, fontWeight: '900', marginTop: 6 }}>{t.tripDone}</Text><Text style={{ fontSize: 32, fontWeight: '900', color: '#00D2B8', marginTop: 2 }}>+৳{tripReceipt?.driver_earning}</Text></View>
          <View style={styles.breakdownCard}><View style={styles.receiptRow}><Text style={styles.recLbl}>Base Fare</Text><Text style={styles.recVal}>৳{fb.base_fare || 0}</Text></View><View style={styles.receiptRow}><Text style={styles.recLbl}>Distance ({tripReceipt?.actual_distance_km || 0} km)</Text><Text style={styles.recVal}>৳{fb.distance_charge || 0}</Text></View><View style={styles.receiptRow}><Text style={styles.recLbl}>Duration ({tripReceipt?.actual_duration_min || 0}m)</Text><Text style={[styles.recVal, { color: '#00D2B8' }]}>+৳{fb.duration_charge || 0}</Text></View>{Number(fb.addons_cost) > 0 && <View style={styles.receiptRow}><Text style={styles.recLbl}>Add-ons / Labor</Text><Text style={[styles.recVal, { color: '#10b981' }]}>+৳{fb.addons_cost}</Text></View>}<View style={[styles.receiptRow, { borderTopWidth: 1, borderColor: '#e2e8f0', marginTop: 4, paddingTop: 4 }]}><Text style={{ fontWeight: '800' }}>Total Fare</Text><Text style={{ fontWeight: '900' }}>৳{tripReceipt?.final_fare}</Text></View><View style={styles.receiptRow}><Text style={styles.recLbl}>Commission</Text><Text style={[styles.recVal, { color: '#e11d48' }]}>-৳{tripReceipt?.platform_commission}</Text></View></View>
          <TouchableOpacity style={[styles.navyBtn, { marginTop: 10 }]} onPress={() => setTripReceipt(null)}><Text style={styles.navyBtnTxt}>{t.ok}</Text></TouchableOpacity>
        </ScrollView></View></View>
      </Modal>

      <DriverMenus screen={menuScreen} setScreen={setMenuScreen} onClose={() => setMenuScreen(null)} user={user} token={token} API={API} onRefreshUser={() => refreshProfile()} onLogout={clearSession} wallet={wallet} txns={txns} withdraws={withdraws} duePayments={duePayments} onReloadWallet={loadWallet} lang={lang} setLang={setLang} nightMode={nightMode} setNightMode={setNightMode} recordOnTrip={recordOnTrip} setRecordOnTrip={setRecordOnTrip} onOpenSafety={() => setSsModal('SAFETY')} onOpenSupport={() => setSsModal('SUPPORT')} />
      <SupportAndSafetyModal visible={!!ssModal} mode={ssModal} onClose={() => setSsModal(null)} token={token} API={API} lang={lang} recordOnTrip={recordOnTrip} setRecordOnTrip={setRecordOnTrip} savedTripAudioUri={savedTripAudioUri} />
      {activeRide && (
        <RideCommModal
          visible={commModal.visible}
          mode={commModal.mode}
          incoming={!!commModal.incoming}
          onClose={() => setCommModal({ visible: false, mode: 'CHAT', incoming: false })}
          rideId={activeRide.id}
          role="DRIVER"
          peerName={activeRide.rider_name}
          peerAvatar={activeRide.rider_avatar}
          peerPhone={activeRide.rider_phone}
          token={token}
          API={API}
          socket={commSocket}
          lang={lang}
        />
      )}
    </View>
  );
}

export default function App() { return (<SafeAreaProvider><DriverMainApp /></SafeAreaProvider>); }

const styles = StyleSheet.create({
  authWrap: { flex: 1, backgroundColor: '#fff' }, authBanner: { height: 210, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center', borderBottomLeftRadius: 30, borderBottomRightRadius: 30 },
  input: { backgroundColor: '#f1f5f9', padding: 14, borderRadius: 12, marginBottom: 12, fontSize: 15 },
  dropdownBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f1f5f9', padding: 14, borderRadius: 12, marginBottom: 12 },
  phoneRow: { flexDirection: 'row', gap: 8, alignItems: 'center' }, flagBox: { backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12 },
  vGridChip: { width: '48%', backgroundColor: '#00D2B8', padding: 12, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  navyBtn: { backgroundColor: '#0F172A', padding: 15, borderRadius: 14, alignItems: 'center', marginTop: 6 }, navyBtnTxt: { color: '#00D2B8', fontWeight: '800', fontSize: 15 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 14 }, orLine: { flex: 1, height: 1, backgroundColor: '#e2e8f0' },
  googleBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#f1f5f9', paddingVertical: 13, borderRadius: 14, borderWidth: 1, borderColor: '#cbd5e1' },
  googleG: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 2 },
  roundIcon: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 6 },
  alertBox: { backgroundColor: '#fef2f2', padding: 16, borderRadius: 18, marginTop: 14, borderWidth: 1, borderColor: '#fecaca' },
  actionRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#fff', padding: 14, borderRadius: 12 },
  grayPill: { flexDirection: 'row', gap: 6, backgroundColor: '#f1f5f9', paddingVertical: 13, borderRadius: 24, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  mapFloating: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', zIndex: 10 },
  earnBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 22, borderWidth: 1.5, borderColor: '#00D2B8', elevation: 6 },
  dueDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#fb7185' },
  peakFloating: { position: 'absolute', flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'center', backgroundColor: '#A3E635', paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, elevation: 6, zIndex: 10 },
  destPillActive: { position: 'absolute', right: 16, bottom: 205, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#065F46', borderWidth: 1.5, borderColor: '#A3E635', paddingLeft: 6, paddingRight: 8, paddingVertical: 6, borderRadius: 28, elevation: 10, zIndex: 12, maxWidth: '78%' },
  destPillIdle: { position: 'absolute', right: 16, bottom: 205, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0F172A', borderWidth: 1.5, borderColor: '#00D2B8', paddingLeft: 6, paddingRight: 8, paddingVertical: 6, borderRadius: 28, elevation: 10, zIndex: 12 },
  destIconBadge: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#00D2B8', alignItems: 'center', justifyContent: 'center' },
  destCountChip: { backgroundColor: '#A3E635', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  destRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  destSetBtn: { backgroundColor: '#16A34A', paddingVertical: 15, borderRadius: 14, alignItems: 'center' },
  destIconBig: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#16A34A', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#A3E635' },
  homeSheet: { position: 'absolute', bottom: 0, left: 0, right: 0, paddingHorizontal: 16, paddingTop: 14, borderTopLeftRadius: 26, borderTopRightRadius: 26, elevation: 20 },
  tealGoBtn: { flexDirection: 'row', gap: 8, backgroundColor: '#00D2B8', paddingVertical: 15, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  cancelRedBtn: { backgroundColor: '#ffe4e6', paddingVertical: 11, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: '#fecdd3' },
  sliderTrack: { height: 58, backgroundColor: '#ffe4e6', borderRadius: 30, borderWidth: 2, borderColor: '#e11d48', justifyContent: 'center', overflow: 'hidden', padding: 4 },
  sliderLabel: { textAlign: 'center', color: '#be123c', fontWeight: '900', fontSize: 14, paddingLeft: 28 },
  sliderThumb: { position: 'absolute', left: 4, width: 50, height: 50, borderRadius: 25, backgroundColor: '#e11d48', alignItems: 'center', justifyContent: 'center', elevation: 5 },
  offlineBtnPremium: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#e11d48', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 20, elevation: 4 },
  queuedCard: { backgroundColor: '#0F172A', padding: 14, borderRadius: 18, borderWidth: 1.5, borderColor: '#A3E635', marginTop: 4 },
  offerCard: { backgroundColor: '#0F172A', padding: 16, borderRadius: 22, borderWidth: 2, borderColor: '#00D2B8', elevation: 14 },
  offerTopRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  offerSvcPill: { backgroundColor: '#A3E635', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8 },
  offerCloseBtn: { width: 34, height: 34, borderRadius: 10, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  offerFare: { color: '#FFFFFF', fontSize: 28, fontWeight: '900', letterSpacing: -0.5, marginVertical: 2 },
  offerMetaRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 2 },
  offerRouteBox: { backgroundColor: '#1E293B', padding: 12, borderRadius: 14, marginTop: 10, marginBottom: 10 },
  offerAcceptBtn: { backgroundColor: '#A3E635', paddingVertical: 15, borderRadius: 14, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: '#00D2B8', elevation: 4 },
  scanCard: { backgroundColor: '#0F172A', padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#00D2B8' },
  scanRing: { position: 'absolute', width: 38, height: 38, borderRadius: 19, backgroundColor: '#00D2B8' },
  scanCore: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  sweepTrack: { height: 4, backgroundColor: '#1e293b', borderRadius: 4, overflow: 'hidden', marginTop: 10 }, sweepBar: { width: 110, height: 4, backgroundColor: '#00D2B8', borderRadius: 4 },
  stepRow: { flexDirection: 'row', gap: 6 }, stepPill: { flex: 1, paddingVertical: 6, borderRadius: 10, alignItems: 'center' },
  liveTimerBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12 },
  waitTimerBar: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: '#A3E635' },
  riderStrip: { flexDirection: 'row', alignItems: 'center', padding: 12, borderRadius: 14, borderWidth: 1 },
  routeIconRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 }, dotTeal: { width: 9, height: 9, borderRadius: 5, backgroundColor: '#00D2B8' }, sqNavy: { width: 9, height: 9, backgroundColor: '#0F172A' },
  stopBadgeSmall: { width: 16, height: 16, borderRadius: 4, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  h1: { fontSize: 30, fontWeight: '800', marginBottom: 10 },
  oppCard: { flexDirection: 'row', alignItems: 'center', padding: 18, borderRadius: 18, borderWidth: 1, marginBottom: 12, gap: 12 },
  questTopBadges: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  questBadgePill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#F0FDFA', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 8, borderWidth: 1, borderColor: '#CCFBF1' },
  questTrophyBox: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#0F172A', borderWidth: 2, borderColor: '#F59E0B', alignItems: 'center', justifyContent: 'center' },
  earnStats: { marginTop: 10, borderTopWidth: 1 }, earnRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1 },
  walletDarkCard: { backgroundColor: '#0F172A', padding: 18, borderRadius: 18, marginVertical: 16, borderWidth: 1, borderColor: '#00D2B8' },
  inboxRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 14, borderBottomWidth: 1 }, tealDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#00D2B8' },
  navBar: { flexDirection: 'row', paddingTop: 9, borderTopWidth: 1, borderColor: '#1e293b' }, navItem: { flex: 1, alignItems: 'center' },
  navBadge: { position: 'absolute', top: -4, right: -8, backgroundColor: '#A3E635', width: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.7)', justifyContent: 'center', padding: 20 },
  receiptCard: { backgroundColor: '#fff', borderRadius: 24, padding: 18 },
  receiptBadge: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  breakdownCard: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginVertical: 6 },
  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }, recLbl: { fontSize: 12, color: '#475569' }, recVal: { fontSize: 12, fontWeight: '800', color: '#0F172A' },
  customToast: { position: 'absolute', left: 18, right: 18, zIndex: 99, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0F172A', padding: 12, borderRadius: 18, elevation: 12, borderWidth: 1.5, borderColor: '#00D2B8' },
  toastIconCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' }
});