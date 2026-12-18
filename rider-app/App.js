import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet, Text, View, TextInput, TouchableOpacity, Platform, Modal,
  ScrollView, Alert, ActivityIndicator, StatusBar, Animated, Image, Share, Linking, Vibration, Switch
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import * as Sharing from 'expo-sharing';
import * as Clipboard from 'expo-clipboard';
import * as MediaLibrary from 'expo-media-library';
import { File, Paths } from 'expo-file-system';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder } from 'expo-audio';
import axios from 'axios';
import { io } from 'socket.io-client';
import LeafletMap from './LeafletMap';
import AccountModal from './AccountModal';
import ServicesModal from './ServicesModal';
import WalletModal from './WalletModal';
import LocalBusModal from './LocalBusModal';
import RideCommModal from './RideCommModal';
import BloodHospitalModal from './BloodHospitalModal';
import SupportAndSafetyModal from './SupportAndSafetyModal';
import SplashScreen from './SplashScreen';
import ZoddirLogo from './ZoddirLogo';
import { PaymentLogo } from './BrandIcons';
import { STRINGS } from './i18n';

function getGoogleSignin() {
  try {
    const { TurboModuleRegistry } = require('react-native');
    if (!TurboModuleRegistry.get('RNGoogleSignin')) return null;
    return require('@react-native-google-signin/google-signin').GoogleSignin;
  } catch { return null; }
}

const API = 'https://uber-bd-platform.onrender.com';
const AUTH_KEY = 'zoddir_rider_auth_v2';
const AUTH_TOKEN_KEY = 'zoddir_rider_token_v2';

const COUNTRIES = [
  { name: 'Bangladesh', code: '+880', flag: '🇧🇩' }, { name: 'India', code: '+91', flag: '🇮🇳' },
  { name: 'Saudi Arabia', code: '+966', flag: '🇸🇦' }, { name: 'UAE', code: '+971', flag: '🇦🇪' },
  { name: 'Malaysia', code: '+60', flag: '🇲🇾' }, { name: 'Singapore', code: '+65', flag: '🇸🇬' },
  { name: 'United Kingdom', code: '+44', flag: '🇬🇧' }, { name: 'United States', code: '+1', flag: '🇺🇸' }
];

function stripHeavyRiderForStorage(usr) {
  if (!usr) return null;
  return {
    id: usr.id, name: usr.name, phone: usr.phone, email: usr.email,
    gender: usr.gender, role: usr.role, is_active: usr.is_active,
    avatar_url: (usr.avatar_url && usr.avatar_url.length < 1500) ? usr.avatar_url : null
  };
}

function calcKmNum(lat1, lon1, lat2, lon2) {
  const R = 6371, dLat = ((lat2 - lat1) * Math.PI) / 180, dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}
function calcKm(lat1, lon1, lat2, lon2) { return calcKmNum(lat1, lon1, lat2, lon2).toFixed(1); }

function getClosestRoutePoint(lat, lng, coords) {
  if (!coords || coords.length < 2) return { idx: 0, distKm: 999 };
  let minKm = 999, bestIdx = 0;
  for (let i = 0; i < coords.length; i++) { const d = calcKmNum(lat, lng, coords[i][0], coords[i][1]); if (d < minKm) { minKm = d; bestIdx = i; } }
  return { idx: bestIdx, distKm: minKm };
}

function getVehicleMeta(vt, rideType) {
  const s = String(vt || '').trim().toUpperCase();
  const isIC = s.endsWith('_IC');
  const base = isIC ? s.slice(0, -3) : s;
  const icTag = isIC ? ' (IC)' : '';

  // অ্যাম্বুলেন্স ৬টি ক্যাটাগরি (১০০% নির্ভুল ম্যাপিং)
  if (base === 'AMB_NON_AC') return { name: `Basic / Non-AC${icTag}`, desc: 'Stretcher + Basic Oxygen', icon: 'ambulance', mci: true, badge: isIC ? 'IC' : 'Fast' };
  if (base === 'AMB_AC') return { name: `AC Ambulance${icTag}`, desc: 'AC + Oxygen & Stretcher', icon: 'ambulance', mci: true, badge: isIC ? 'IC' : 'AC' };
  if (base === 'AMB_ICU') return { name: `ICU Life Support${icTag}`, desc: 'Ventilator & Monitor', icon: 'heart-pulse', mci: true, badge: 'ICU' };
  if (base === 'AMB_NICU') return { name: `NICU / CCU Van${icTag}`, desc: 'Neonatal & Cardiac Care', icon: 'baby-carriage', mci: true, badge: 'NICU' };
  if (base === 'AMB_FREEZING') return { name: `Freezing / Mortuary${icTag}`, desc: 'Temp Controlled Van', icon: 'snowflake', mci: true, badge: 'Freezer' };
  if (base === 'AMB_VIP') return { name: `VIP / Air Transfer${icTag}`, desc: 'Long-range Medical Support', icon: 'ambulance', mci: true, badge: 'VIP' };

  // ট্রাক ৯টি ক্যাটাগরি
  if (base === 'TRK_MINI_OPEN') return { name: `Mini Pickup 7ft${icTag}`, desc: '1 Ton • Open Body', icon: 'truck', mci: true, badge: isIC ? 'IC' : '1T' };
  if (base === 'TRK_MINI_COV') return { name: `Mini Covered 7ft${icTag}`, desc: '1 Ton • Rain Safe', icon: 'truck-cargo-container', mci: true, badge: isIC ? 'IC' : '1T' };
  if (base === 'TRK_MED_OPEN') return { name: `Medium Pickup 9-12ft${icTag}`, desc: '1.5 - 2 Ton • Open', icon: 'truck', mci: true, badge: '2T' };
  if (base === 'TRK_COV_MED') return { name: `Covered Van 12-16ft${icTag}`, desc: '3 - 5 Ton • Shifting', icon: 'truck-delivery', mci: true, badge: '5T' };
  if (base === 'TRK_COV_HVY') return { name: `Heavy Covered 16-23ft${icTag}`, desc: '7 - 10 Ton • Industrial', icon: 'truck-delivery', mci: true, badge: '10T' };
  if (base === 'TRK_OPEN_5T') return { name: `Open Truck 14-16ft${icTag}`, desc: '5 Ton • Bulk Goods', icon: 'truck-flatbed', mci: true, badge: '5T' };
  if (base === 'TRK_OPEN_15T') return { name: `Heavy Open 18-23ft${icTag}`, desc: '10 - 15 Ton • Intercity', icon: 'truck-flatbed', mci: true, badge: '15T' };
  if (base === 'TRK_FREEZER') return { name: `Freezer Van${icTag}`, desc: 'Frozen Food / Medicine', icon: 'snowflake', mci: true, badge: 'Cold' };
  if (base === 'TRK_DUMP') return { name: `Dump / Drum Truck${icTag}`, desc: 'Sand / Stone (Direct + Bid)', icon: 'dump-truck', mci: true, badge: 'Bid' };

  // রাইড শেয়ারিং ক্যাটাগরি
  if (vt === 'XL_IC') return { name: 'Zoddir XL Intercity', desc: 'Noah / HiAce Long Route', icon: 'van-passenger', mci: true, badge: 'IC' };
  if (vt === 'CAR_IC') return { name: 'Car Intercity (Go + Prem)', desc: 'AC Sedan Long Route', icon: 'car-sport', badge: 'IC' };
  if (vt === 'CNG_IC') return { name: 'Zoddir CNG Intercity', desc: 'CNG Long Route', icon: 'rickshaw', mci: true, badge: 'IC' };
  if (vt === 'BIKE_IC') return { name: 'Zoddir Moto Intercity', desc: 'Bike Long Route', icon: 'motorbike', mci: true, badge: 'IC' };
  if (vt === 'XL') return { name: 'Zoddir XL (Noah/HiAce)', desc: '6-7 Seats', icon: 'van-passenger', mci: true, badge: 'XL' };
  if (vt === 'PREMIUM') return { name: 'Zoddir Premium', desc: 'Luxury Sedan', icon: 'crown', mci: true, badge: 'VIP' };
  if (vt === 'CAR') return { name: rideType === 'PARCEL' ? 'Parcel Car' : 'Zoddir Go', desc: 'AC Car • 4 seats', icon: 'car-sport', badge: 'Faster' };
  if (vt === 'CNG') return { name: 'Zoddir CNG', desc: 'Auto • 3 seats', icon: 'rickshaw', mci: true, badge: null };
  return { name: rideType === 'PARCEL' ? 'Parcel Bike' : 'Zoddir Moto', desc: 'Fast Bike', icon: 'motorbike', mci: true, badge: null };
}

function isDhakaBigTruckRestricted(vType, pickup, drop, pAddr, dAddr) {
  const base = String(vType || '').replace('_IC', '');
  if (!['TRK_COV_MED', 'TRK_COV_HVY', 'TRK_OPEN_5T', 'TRK_OPEN_15T', 'TRK_DUMP'].includes(base)) return false;
  const inDhaka = (pt, addr) => {
    if (String(addr || '').toLowerCase().includes('dhaka') || String(addr || '').includes('ঢাকা')) return true;
    return pt && pt.lat >= 23.66 && pt.lat <= 23.95 && pt.lng >= 90.28 && pt.lng <= 90.52;
  };
  return inDhaka(pickup, pAddr) || inDhaka(drop, dAddr);
}

function ProgressBar() {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => { Animated.loop(Animated.timing(anim, { toValue: 1, duration: 1400, useNativeDriver: true })).start(); }, []);
  const translateX = anim.interpolate({ inputRange: [0, 1], outputRange: [-180, 320] });
  return <View style={styles.progTrack}><Animated.View style={[styles.progFill, { transform: [{ translateX }] }]} /></View>;
}

function RiderMainApp() {
  const insets = useSafeAreaInsets();
  const TOP_PAD = Math.max(insets.top + 6, Platform.OS === 'android' ? (StatusBar.currentHeight || 28) + 8 : 48);
  const BOT_PAD = Math.max(insets.bottom, 8);

  const [showSplash, setShowSplash] = useState(true); const [authLoaded, setAuthLoaded] = useState(false);
  const [lang, setLang] = useState('en'); const t = STRINGS[lang], bn = lang === 'bn';

  const [user, setUser] = useState(null); const [token, setToken] = useState('');
  const [isRegister, setIsRegister] = useState(false); const [country, setCountry] = useState(COUNTRIES[0]);
  const [countryModal, setCountryModal] = useState(false);
  const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [phone, setPhone] = useState('');
  const [password, setPassword] = useState(''); const [loading, setLoading] = useState(false);
  const [gFinishModal, setGFinishModal] = useState(false); const [gIdToken, setGIdToken] = useState('');
  const [gName, setGName] = useState(''); const [gEmail, setGEmail] = useState(''); const [gPhone, setGPhone] = useState('');

  const [toast, setToast] = useState(null);
  const showToast = (title, msg, iconName = 'checkmark-circle', iconColor = '#00D2B8') => { setToast({ title, msg, iconName, iconColor }); setTimeout(() => setToast(null), 4000); };

  const [forgotOpen, setForgotOpen] = useState(false); const [fEmail, setFEmail] = useState('');const [fMode, setFMode] = useState('WA'); const [fPhone, setFPhone] = useState('');
  const [fCode, setFCode] = useState(''); const [fNewPass, setFNewPass] = useState(''); const [fSent, setFSent] = useState(false);
  const [mainTab, setMainTab] = useState('HOME'); const [stage, setStage] = useState('MAIN');

  const [pickup, setPickup] = useState({ lat: 23.8103, lng: 90.4125 });
  const [pickupAddress, setPickupAddress] = useState('Current location'); const [pickupQuery, setPickupQuery] = useState('Current location');
  const [stops, setStops] = useState([]); const [drop, setDrop] = useState(null);
  const [dropAddress, setDropAddress] = useState(''); const [dropQuery, setDropQuery] = useState('');
  const [activeField, setActiveField] = useState('DROP'); const [searchResults, setSearchResults] = useState([]);
  const [searchingPlaces, setSearchingPlaces] = useState(false); const [recenterCount, setRecenterCount] = useState(0);
  const [centerTemp, setCenterTemp] = useState(null); const [mapPinLabel, setMapPinLabel] = useState('Move map to set pin...');
  const [nearbyDrivers, setNearbyDrivers] = useState([]);

  const [rideType, setRideType] = useState('RIDE'); const [rideScope, setRideScope] = useState('LOCAL');
  const [activeDistrict, setActiveDistrict] = useState(''); const [rentalHours, setRentalHours] = useState(1);
  const [parcelMeta, setParcelMeta] = useState(null);
  const [ambMeta, setAmbMeta] = useState(null); const [truckMeta, setTruckMeta] = useState(null);
  const [isBidding, setIsBidding] = useState(false); const [incomingBids, setIncomingBids] = useState([]);
  const [fareProposal, setFareProposal] = useState(null);

  const [routeCoords, setRouteCoords] = useState([]); const routeCoordsRef = useRef([]);
  const lastLiveRouteRef = useRef({ key: '', lat: 0, lng: 0, time: 0 }); const lastPollHashRef = useRef('');
  const [tripMeta, setTripMeta] = useState(null); const [tripSec, setTripSec] = useState(0);
  const [estimates, setEstimates] = useState([]); const [selectedVehicle, setSelectedVehicle] = useState('CAR');
  const [promoCode, setPromoCode] = useState(''); const [paymentMethod, setPaymentMethod] = useState('CASH');
  const [pubSettings, setPubSettings] = useState({});
  const [walletModal, setWalletModal] = useState(false);
const [busModal, setBusModal] = useState(false);
const [commModal, setCommModal] = useState({ visible: false, mode: 'CHAT' });
const [commSocket, setCommSocket] = useState(null);
const [walletBal, setWalletBal] = useState(0);
useEffect(() => {
  if (!token) return;
  fetch(`${API}/api/wallet/status`, { headers: { Authorization: `Bearer ${token}` } })
    .then(r => r.json()).then(d => { if (d && d.balance !== undefined) setWalletBal(Number(d.balance || 0)); }).catch(() => {});
}, [token]);
  const [activeRide, setActiveRide] = useState(null); const activeRideRef = useRef(null);
  const [completedReceipt, setCompletedReceipt] = useState(null); const completedReceiptRef = useRef(null);
  const [copiedNum, setCopiedNum] = useState(false); const [searchElapsed, setSearchElapsed] = useState(0);
  const [driverLoc, setDriverLoc] = useState(null); const [history, setHistory] = useState([]);

  const [midTripEditModal, setMidTripEditModal] = useState(false); const [midStops, setMidStops] = useState([]);
  const [midDropAddress, setMidDropAddress] = useState(''); const [midDropCoords, setMidDropCoords] = useState(null);
  const [midDropQuery, setMidDropQuery] = useState(''); const [midActiveField, setMidActiveField] = useState('DROP');
  const [priceChangeConfirm, setPriceChangeConfirm] = useState(null);
  const [revRating, setRevRating] = useState(0); const [revTags, setRevTags] = useState([]); const [revComment, setRevComment] = useState('');

  const [ssModal, setSsModal] = useState(null); const [recordOnTrip, setRecordOnTrip] = useState(false);
  const [isTripRecording, setIsTripRecording] = useState(false); const [savedTripAudioUri, setSavedTripAudioUri] = useState(null);
  const tripRecorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [modalMode, setModalMode] = useState(null); const [serviceModal, setServiceModal] = useState(null);
  const [bloodModal, setBloodModal] = useState(false); const [cancelStep, setCancelStep] = useState(0);
  const searchTimer = useRef(null);
  useEffect(() => { activeRideRef.current = activeRide; }, [activeRide]);
  useEffect(() => { completedReceiptRef.current = completedReceipt; }, [completedReceipt]);
  useEffect(() => { routeCoordsRef.current = routeCoords; }, [routeCoords]);

  const saveSession = async (tkn, usr) => {
    try { await AsyncStorage.setItem(AUTH_TOKEN_KEY, String(tkn || '')); await AsyncStorage.setItem(AUTH_KEY, JSON.stringify({ token: tkn, user: stripHeavyRiderForStorage(usr) })); } catch {}
  };
  const clearSession = async () => {
    try { await AsyncStorage.multiRemove([AUTH_KEY, AUTH_TOKEN_KEY]); } catch {}
    setUser(null); setToken(''); setActiveRide(null); setCompletedReceipt(null);
  };

  useEffect(() => {
    (async () => {
      try {
        const raw = await AsyncStorage.getItem(AUTH_KEY), rawTkn = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
        if (raw) {
          const parsed = JSON.parse(raw), tkn = parsed?.token || rawTkn;
          if (tkn && parsed?.user) {
            setToken(tkn); setUser(parsed.user);
            axios.get(`${API}/api/auth/me`, { headers: { Authorization: `Bearer ${tkn}` } }).then((r) => { if (r.data?.user) { setUser(r.data.user); saveSession(tkn, r.data.user); } }).catch((err) => { if (err.response?.status === 401) clearSession(); });
          }
        }
      } catch {}
      setAuthLoaded(true);
    })();
  }, []);

  useEffect(() => {
    const startTripRec = async () => {
      if (recordOnTrip && activeRide?.status === 'STARTED' && !isTripRecording) {
        try { const p = await AudioModule.requestRecordingPermissionsAsync(); if (p.granted) { await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true }); await tripRecorder.prepareToRecordAsync(); tripRecorder.record(); setIsTripRecording(true); } } catch {}
      } else if (isTripRecording && activeRide?.status !== 'STARTED') {
        try { await tripRecorder.stop(); await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true }); if (tripRecorder.uri) setSavedTripAudioUri(tripRecorder.uri); } catch {}
        setIsTripRecording(false);
      }
    };
    startTripRec();
  }, [activeRide?.status, recordOnTrip]);

  const loadSettings = () => {
    axios.get(`${API}/api/settings/public`).then((r) => {
      const s = r.data || {}; setPubSettings(s); const gs = getGoogleSignin();
      if (s.google_web_client_id && gs) { try { gs.configure({ webClientId: s.google_web_client_id }); } catch {} }
      if ((paymentMethod === 'BKASH' && s.enable_bkash === 'false') || (paymentMethod === 'NAGAD' && s.enable_nagad === 'false') || (paymentMethod === 'CARD' && s.enable_card === 'false')) setPaymentMethod('CASH');
    }).catch(() => {});
  };

  const reverseGeo = async (lat, lng, cb) => {
    try {
      const res = await axios.get(`https://photon.komoot.io/reverse?lon=${lng}&lat=${lat}`);
      const p = res.data.features?.[0]?.properties;
      if (p) cb([p.name, p.street, p.district || p.city].filter(Boolean).slice(0, 2).join(', ') || `${lat.toFixed(4)}, ${lng.toFixed(4)}`);
    } catch { cb(`${lat.toFixed(4)}, ${lng.toFixed(4)}`); }
  };

  const loadNearby = async (lat, lng, vType = null) => {
    try { const res = await axios.get(`${API}/api/drivers/nearby?lat=${lat}&lng=${lng}${vType ? `&vehicle_type=${vType}` : ''}`); setNearbyDrivers(res.data.drivers || []); } catch {}
  };

  const fetchGPS = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status === 'granted') {
        const loc = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        const coords = { lat: loc.coords.latitude, lng: loc.coords.longitude };
        setPickup(coords); reverseGeo(coords.lat, coords.lng, (addr) => { setPickupAddress(addr); setPickupQuery(addr); });
        loadNearby(coords.lat, coords.lng, stage === 'CHOOSE' ? selectedVehicle : null);
      }
    } catch {}
  };

  const loadHistory = async () => {
    if (!token) return;
    try { const res = await axios.get(`${API}/api/rides/history`, { headers: { Authorization: `Bearer ${token}` } }); setHistory(res.data.rides || []); } catch {}
  };

  useEffect(() => { fetchGPS(); loadSettings(); }, []);
  useEffect(() => {
    if (stage === 'CHOOSE' || stage === 'MAIN') {
      const nType = stage === 'CHOOSE' ? (rideType === 'AMBULANCE' ? 'AMB_ALL' : rideType === 'TRUCK' ? 'TRK_ALL' : null) : null;
      loadNearby(pickup.lat, pickup.lng, nType); loadSettings();
      const iv = setInterval(() => loadNearby(pickup.lat, pickup.lng, nType), 4000);
      return () => clearInterval(iv);
    }
  }, [stage, selectedVehicle, pickup.lat, pickup.lng]);

  useEffect(() => {
    if (activeRide?.status === 'SEARCHING') {
      const iv = setInterval(() => setSearchElapsed(Math.max(0, Math.floor((Date.now() - new Date(activeRide.created_at).getTime()) / 1000))), 1000);
      return () => clearInterval(iv);
    } else setSearchElapsed(0);
  }, [activeRide?.status, activeRide?.created_at]);

  useEffect(() => {
    if (activeRide?.status === 'STARTED' && activeRide.started_at) {
      const iv = setInterval(() => setTripSec(Math.max(0, Math.floor((Date.now() - new Date(activeRide.started_at).getTime()) / 1000))), 1000);
      return () => clearInterval(iv);
    } else setTripSec(0);
  }, [activeRide?.status, activeRide?.started_at]);

  useEffect(() => {
    if (activeRide?.status === 'SEARCHING' && activeRide?.is_bidding && token) {
      const fetchBids = () => axios.get(`${API}/api/rides/${activeRide.id}/bids`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => setIncomingBids(r.data.bids || [])).catch(() => {});
      fetchBids();
      const iv = setInterval(fetchBids, 3500);
      return () => clearInterval(iv);
    } else setIncomingBids([]);
  }, [activeRide?.id, activeRide?.status, activeRide?.is_bidding, token]);

  useEffect(() => {
    if (stage !== 'ACTIVE' || !activeRide || activeRide.status === 'SEARCHING') return;
    const stList = Array.isArray(activeRide.meta_json?.stops) ? activeRide.meta_json.stops : [];
    const origLat = driverLoc?.lat || activeRide.pickup_lat, origLng = driverLoc?.lng || activeRide.pickup_lng;
    const routeKey = `${activeRide.id}_${activeRide.status}_${activeRide.drop_lat}_${activeRide.drop_lng}_${stList.length}`;
    const prev = lastLiveRouteRef.current, now = Date.now(), curCoords = routeCoordsRef.current;
    if (prev.key === routeKey && curCoords.length >= 2) {
      const { idx, distKm } = getClosestRoutePoint(origLat, origLng, curCoords);
      if (distKm <= 0.04) { if (idx > 0) setRouteCoords([[origLat, origLng], ...curCoords.slice(idx)]); if (now - prev.time < 12000) return; }
      else if (now - prev.time < 2500) return;
    }
    lastLiveRouteRef.current = { key: routeKey, lat: origLat, lng: origLng, time: now };
    const waypoints = ['ACCEPTED', 'ARRIVED'].includes(activeRide.status) ? [[origLng, origLat], [activeRide.pickup_lng, activeRide.pickup_lat]] : [[origLng, origLat], ...stList.map((s) => [s.lng, s.lat]), [activeRide.drop_lng, activeRide.drop_lat]];
    axios.get(`${API}/api/route/shortest?waypoints=${encodeURIComponent(waypoints.map(([lng, lat]) => `${lng},${lat}`).join(';'))}`, { timeout: 12000 })
      .then((r) => { if (r.data.route_coords?.length) { setRouteCoords([[origLat, origLng], ...r.data.route_coords]); setTripMeta((old) => ({ ...(old || {}), km: r.data.distance_km, min: r.data.duration_min })); } })
      .catch(() => { if (!curCoords.length) setRouteCoords(waypoints.map(([lng, lat]) => [lat, lng])); });
  }, [stage, activeRide?.id, activeRide?.status, activeRide?.drop_lat, activeRide?.drop_lng, activeRide?.meta_json, driverLoc?.lat, driverLoc?.lng]);

  useEffect(() => {
    if (!completedReceipt || completedReceipt.payment_status === 'PAID' || !token) return;
    const iv = setInterval(async () => {
      try {
        const res = await axios.get(`${API}/api/rides/my-active`, { headers: { Authorization: `Bearer ${token}` } });
        if (!res.data.pending_payment_ride) { setCompletedReceipt((prev) => (prev ? { ...prev, payment_status: 'PAID' } : null)); showToast('Payment Confirmed', 'Thank you!', 'checkmark-circle', '#A3E635'); }
      } catch {}
    }, 3000);
    return () => clearInterval(iv);
  }, [completedReceipt?.id, completedReceipt?.payment_status, token]);

  useEffect(() => {
    if (!user?.id || !token) return;
    loadHistory();
    const socket = io(API, { transports: ['websocket'] });
    setCommSocket(socket);
      socket.on('online_call_incoming', () => setCommModal({ visible: true, mode: 'CALL', incoming: true }));
    socket.on('connect', () => socket.emit('join_room', { role: 'RIDER', userId: user.id }));
    socket.on('new_ride_bid', (data) => {
      if (data?.bid && activeRideRef.current?.id === data.ride_id) {
        setIncomingBids((prev) => [data.bid, ...prev.filter((b) => b.driver_id !== data.bid.driver_id)]);
        try { Vibration.vibrate([0, 200, 100, 200]); } catch {}
        showToast('New Driver Bid!', `${data.bid.name} offered ৳${data.bid.bid_amount}`, 'cash', '#A3E635');
      }
    });
    socket.on('fare_proposed', (data) => { if (data?.ride && activeRideRef.current?.id === data.ride.id) { setFareProposal(data); try { Vibration.vibrate([0, 300, 150, 300]); } catch {} } });
    socket.on('ride_accepted', (r) => {
      setActiveRide(r);
      if (r?.driver_lat && r?.driver_lng) setDriverLoc({ lat: Number(r.driver_lat), lng: Number(r.driver_lng) });
      setIncomingBids([]);
      setStage('ACTIVE');
      showToast('Driver Assigned', r.driver_finishing_prev ? `${r.driver_name} is finishing a nearby trip.` : `${r.driver_name} is on the way.`, 'car-sport', '#00D2B8');
    });
    socket.on('driver_arrived', (r) => { setActiveRide((prev) => ({ ...(prev || {}), ...r, driver_finishing_prev: false })); setStage('ACTIVE'); try { Vibration.vibrate([0, 400, 200, 400]); } catch {} showToast('Driver Arrived', 'Driver waiting at pickup.', 'location', '#A3E635'); });
    socket.on('ride_started', (r) => { setActiveRide((prev) => ({ ...(prev || {}), ...r, driver_finishing_prev: false })); setStage('ACTIVE'); showToast('Trip Started', 'Live tracking active.', 'navigate', '#00D2B8'); });
    socket.on('ride_route_updated', (data) => { setActiveRide((prev) => ({ ...(prev || {}), ...data.ride })); if (data.route_coords) setRouteCoords(data.route_coords); if (data.stops) setStops(data.stops); showToast('Route Updated', `New Est: BDT ${data.new_fare}`, 'map', '#A3E635'); });
    socket.on('ride_completed', (r) => {
      const prev = activeRideRef.current; setActiveRide(null); setRevRating(0); setRevTags([]); setRevComment(''); setCopiedNum(false);
      setCompletedReceipt({ ...r, driver_qr: r.driver_qr || prev?.driver_qr, driver_bkash: r.driver_bkash || prev?.driver_bkash, driver_nagad: r.driver_nagad || prev?.driver_nagad });
      setStage('MAIN'); loadHistory();
    });
    socket.on('payment_confirmed', (r) => { setCompletedReceipt((prev) => (prev ? { ...prev, ...r, payment_status: 'PAID' } : null)); showToast('Payment Confirmed', 'Driver confirmed receipt!', 'checkmark-circle', '#A3E635'); });
    socket.on('ride_cancelled', () => { showToast('Ride Cancelled', 'Trip cancelled.', 'close-circle', '#fb7185'); resetToHome(); });
    socket.on('driver_live_location', (loc) => setDriverLoc(loc));

    const checkActive = async () => {
      try {
        const res = await axios.get(`${API}/api/rides/my-active`, { headers: { Authorization: `Bearer ${token}` } });
        const act = res.data.ride || null, pend = res.data.pending_payment_ride || null;
        if (act?.driver_lat && act?.driver_lng) setDriverLoc({ lat: Number(act.driver_lat), lng: Number(act.driver_lng) });
        const sig = JSON.stringify({ id: act?.id, st: act?.status, dr: act?.driver_id, fin: act?.driver_finishing_prev, dlat: act?.drop_lat, p: pend?.id });
        if (sig === lastPollHashRef.current) return; lastPollHashRef.current = sig;
        if (act) {
          setActiveRide(act); setPickup({ lat: act.pickup_lat, lng: act.pickup_lng }); setPickupAddress(act.pickup_address || 'Pickup');
          setDrop({ lat: act.drop_lat, lng: act.drop_lng }); setDropAddress(act.drop_address || 'Destination');
          if (act.meta_json?.stops) setStops(act.meta_json.stops); setStage('ACTIVE');
        } else {
          if (activeRideRef.current) { setActiveRide(null); setStage('MAIN'); }
          if (pend) setCompletedReceipt(pend); else if (completedReceiptRef.current?.payment_status === 'PENDING') setCompletedReceipt((prev) => (prev ? { ...prev, payment_status: 'PAID' } : null));
        }
      } catch {}
    };
    checkActive(); const timer = setInterval(checkActive, 4500);
    return () => { socket.disconnect(); clearInterval(timer); };
  }, [user?.id, token]);

  const clearSearchPlan = () => {
    setDrop(null); setDropAddress(''); setDropQuery(''); setStops([]);
    setSearchResults([]); setSearchingPlaces(false); setTripMeta(null);
    setEstimates([]); setRouteCoords([]); setActiveField('DROP');
  };

  const resetToHome = () => {
    setActiveRide(null); setCancelStep(0); setStage('MAIN'); clearSearchPlan();
    setDriverLoc(null); setRideType('RIDE'); setRideScope('LOCAL'); setParcelMeta(null);
    setAmbMeta(null); setTruckMeta(null); setIsBidding(false); setIncomingBids([]); setFareProposal(null);
    setMidTripEditModal(false); setPriceChangeConfirm(null);
    lastLiveRouteRef.current = { key: '', lat: 0, lng: 0, time: 0 }; lastPollHashRef.current = ''; loadHistory();
  };

  const handleAuth = async () => {
    if (!phone || !password) return Alert.alert('Required', 'Enter mobile & password');
    setLoading(true);
    try {
      const ep = isRegister ? '/api/auth/register' : '/api/auth/login';
      const formattedPhone = phone.startsWith('+') ? phone : `${country.code}${phone.replace(/^0+/, '')}`;
      const res = await axios.post(`${API}${ep}`, isRegister ? { name: name || 'Rider', email, phone: formattedPhone, password, role: 'RIDER' } : { phone, dial_code: country.code, password, role: 'RIDER' });
      setUser(res.data.user); setToken(res.data.token); await saveSession(res.data.token, res.data.user);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Connection failed'); }
    setLoading(false);
  };

  const handleGoogleAuth = async (isRegMode = false) => {
    const gs = getGoogleSignin();
    if (!gs) {
      if (isRegMode) { setIsRegister(true); return; }
      return Alert.alert('APK Required', bn ? 'Google Sign-In শুধু EAS Build করা আসল APK-তে কাজ করে।' : 'Google Sign-In works in the built APK.');
    }
    const webId = pubSettings.google_web_client_id;
    if (!webId) return Alert.alert('Google Setup Needed', bn ? 'অ্যাডমিন প্যানেলের Settings থেকে Google Web Client ID যোগ করুন।' : 'Admin needs to add Google Web Client ID.');
    setLoading(true);
    try {
      gs.configure({ webClientId: webId });
      await gs.hasPlayServices({ showPlayServicesUpdateDialog: true });
      try { await gs.signOut(); } catch {}
      const resp = await gs.signIn(), idToken = resp?.data?.idToken || resp?.idToken;
      if (resp?.type === 'cancelled') { setLoading(false); return; }
      if (!idToken) { setLoading(false); return Alert.alert('Google Sign-In', bn ? 'কোনো Gmail অ্যাকাউন্ট নির্বাচন করা হয়নি। এগিয়ে যেতে একটি Google অ্যাকাউন্ট বেছে নিন।' : 'No Gmail account selected. Please choose a Google account to continue.'); }
      const res = await axios.post(`${API}/api/auth/google`, { id_token: idToken, role: 'RIDER', mode: isRegMode ? 'REGISTER' : 'LOGIN' });
      if (res.data.needs_completion) {
        setGIdToken(idToken); setGName(res.data.google_profile?.name || ''); setGEmail(res.data.google_profile?.email || ''); setGPhone(''); setGFinishModal(true);
      } else { setUser(res.data.user); setToken(res.data.token); await saveSession(res.data.token, res.data.user); }
    } catch (err) { if (err?.code !== 'SIGN_IN_CANCELLED') Alert.alert('Google Sign-In', err.response?.data?.error || err.message || 'Sign-in failed'); }
    setLoading(false);
  };

  const submitGoogleFinish = async () => {
    if (!gName.trim() || !gPhone.trim()) return Alert.alert('Required', bn ? 'আপনার নাম ও মোবাইল নম্বর দিন' : 'Enter your full name and mobile number');
    setLoading(true);
    try {
      const formattedPhone = gPhone.startsWith('+') ? gPhone.trim() : `${country.code}${gPhone.trim().replace(/^0+/, '')}`;
      const res = await axios.post(`${API}/api/auth/google-complete`, { id_token: gIdToken, role: 'RIDER', name: gName.trim(), phone: formattedPhone });
      setGFinishModal(false); setUser(res.data.user); setToken(res.data.token); await saveSession(res.data.token, res.data.user);
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Could not complete registration'); }
    setLoading(false);
  };
  const sendForgotCode = async () => {
    if (fMode === 'WA' && !fPhone.trim()) return Alert.alert('Required', bn ? 'আপনার মোবাইল নম্বর দিন' : 'Enter your mobile number');
    if (fMode === 'EMAIL' && !fEmail.trim()) return Alert.alert('Required', 'Enter email');
    setLoading(true);
    try {
      const res = fMode === 'WA'
        ? await axios.post(`${API}/api/auth/forgot-whatsapp`, { phone: fPhone.trim(), dial_code: country.code, role: 'RIDER' })
        : await axios.post(`${API}/api/auth/forgot-password`, { email: fEmail, role: 'RIDER' });
      setFSent(true); Alert.alert('Sent', res.data.message || 'OTP sent!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };
  const submitResetPassword = async () => {
    if (!fCode || !fNewPass) return Alert.alert('Required', 'Enter code & new password');
    setLoading(true);
    try {
      if (fMode === 'WA') await axios.post(`${API}/api/auth/reset-whatsapp`, { phone: fPhone.trim(), dial_code: country.code, role: 'RIDER', code: fCode, new_password: fNewPass });
      else await axios.post(`${API}/api/auth/reset-password`, { email: fEmail, role: 'RIDER', code: fCode, new_password: fNewPass });
      Alert.alert('Success', bn ? 'পাসওয়ার্ড পরিবর্তন হয়েছে!' : 'Password changed!');
      setForgotOpen(false); setFSent(false); setFCode(''); setFNewPass('');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Invalid code'); }
    setLoading(false);
  };
  
  const searchPlace = (text, field) => {
    setActiveField(field);
    if (field === 'PICKUP') setPickupQuery(text);
    else if (field === 'DROP') setDropQuery(text);
    else if (field.startsWith('STOP_')) { const idx = Number(field.split('_')[1]); setStops((prev) => prev.map((s, i) => (i === idx ? { ...s, query: text } : s))); }
    else if (field === 'MID_DROP') setMidDropQuery(text);
    else if (field.startsWith('MID_STOP_')) { const idx = Number(field.split('_')[2]); setMidStops((prev) => prev.map((s, i) => (i === idx ? { ...s, query: text } : s))); }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (text.trim().length < 2) { setSearchResults([]); setSearchingPlaces(false); return; }
    setSearchingPlaces(true);
    searchTimer.current = setTimeout(async () => { try { const res = await axios.get(`${API}/api/places/search?q=${encodeURIComponent(text)}&lat=${pickup.lat}&lng=${pickup.lng}`); setSearchResults(res.data.places || []); } catch { setSearchResults([]); } setSearchingPlaces(false); }, 200);
  };

  const applySelectedLocation = (coords, title) => {
    setSearchResults([]);
    if (activeField === 'PICKUP') { setPickup(coords); setPickupAddress(title); setPickupQuery(title); setActiveField('DROP'); setStage('PLAN'); }
    else if (activeField.startsWith('STOP_')) { const idx = Number(activeField.split('_')[1]); setStops((prev) => prev.map((s, i) => (i === idx ? { ...coords, address: title, query: title } : s))); setActiveField('DROP'); setStage('PLAN'); }
    else if (activeField === 'MID_DROP') { setMidDropCoords(coords); setMidDropAddress(title); setMidDropQuery(title); }
    else if (activeField.startsWith('MID_STOP_')) { const idx = Number(activeField.split('_')[2]); setMidStops((prev) => prev.map((s, i) => (i === idx ? { ...coords, address: title, query: title } : s))); }
    else {
      const defVeh = rideType === 'PARCEL' ? 'BIKE' : rideType === 'AMBULANCE' ? 'AMB_NON_AC' : rideType === 'TRUCK' ? 'TRK_MINI_OPEN' : rideType === 'RENTAL' ? 'CAR' : selectedVehicle;
      openChooseRide(pickup, coords, title, defVeh, rideType, rentalHours);
    }
  };

  const addStopSlot = () => { if (stops.length >= 5) return Alert.alert('Max 5 Stops', 'Max 5 stops.'); const nextIdx = stops.length; setStops([...stops, { lat: null, lng: null, address: '', query: '' }]); setActiveField(`STOP_${nextIdx}`); };
  const removeStopSlot = (idx) => { setStops(stops.filter((_, i) => i !== idx)); setActiveField('DROP'); };

  const openMidTripEditor = () => {
    if (!activeRide) return;
    const currentStops = Array.isArray(activeRide.meta_json?.stops) ? activeRide.meta_json.stops : [];
    setMidStops(currentStops.map((s) => ({ ...s, query: s.address || '' })));
    setMidDropAddress(activeRide.drop_address || ''); setMidDropQuery(activeRide.drop_address || '');
    setMidDropCoords({ lat: activeRide.drop_lat, lng: activeRide.drop_lng }); setMidTripEditModal(true);
  };

  const previewMidTripChanges = async () => {
    if (!activeRide || !midDropCoords) return; setLoading(true);
    try {
      const validStops = midStops.filter((s) => s.lat && s.lng);
      const res = await axios.post(`${API}/api/rides/estimate`, { pickup_lat: activeRide.pickup_lat, pickup_lng: activeRide.pickup_lng, drop_lat: midDropCoords.lat, drop_lng: midDropCoords.lng, stops: validStops, promo_code: activeRide.promo_code, ride_type: activeRide.ride_type, rider_id: user.id, meta_json: activeRide.meta_json || {} });
      let targetVt = activeRide.vehicle_type;
      if (res.data.ride_scope === 'INTERCITY') { if (!targetVt.endsWith('_IC')) targetVt = targetVt === 'PREMIUM' ? 'CAR_IC' : `${targetVt}_IC`; } else targetVt = targetVt.replace('_IC', '');
      const chosen = (res.data.estimates || []).find((e) => e.vehicle_type === targetVt) || res.data.estimates[0];
      setPriceChangeConfirm({ newFare: chosen ? chosen.estimated_fare : activeRide.estimated_fare, newDropAddress: midDropAddress, newDropCoords: midDropCoords, newStops: validStops, routeCoords: res.data.route_coords });
    } catch { Alert.alert('Error', 'Could not recalculate route'); }
    setLoading(false);
  };

  const confirmMidTripUpdate = async () => {
    if (!priceChangeConfirm || !activeRide) return; setLoading(true);
    try {
      const res = await axios.put(`${API}/api/rides/${activeRide.id}/edit-route`, { drop_lat: priceChangeConfirm.newDropCoords.lat, drop_lng: priceChangeConfirm.newDropCoords.lng, drop_address: priceChangeConfirm.newDropAddress, stops: priceChangeConfirm.newStops }, { headers: { Authorization: `Bearer ${token}` } });
      setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride })); if (res.data.route_coords) setRouteCoords(res.data.route_coords);
      setStops(priceChangeConfirm.newStops); setDrop(priceChangeConfirm.newDropCoords); setDropAddress(priceChangeConfirm.newDropAddress);
      setPriceChangeConfirm(null); setMidTripEditModal(false); showToast('Route Updated', 'Sent to driver.', 'checkmark-circle', '#A3E635');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Update failed'); }
    setLoading(false);
  };

  const openChooseRide = async (pCoords, dCoords, dLabel, vType = selectedVehicle, rType = rideType, hrs = rentalHours, overrideMeta = null) => {
    const validStops = stops.filter((s) => s.lat && s.lng);
    const estMeta = overrideMeta || (rType === 'AMBULANCE' ? ambMeta : rType === 'TRUCK' ? truckMeta : {}) || {};
    setDrop(dCoords); setDropAddress(dLabel); setDropQuery(dLabel); setStage('CHOOSE'); setLoading(true);
    try {
      const res = await axios.post(`${API}/api/rides/estimate`, { pickup_lat: pCoords.lat, pickup_lng: pCoords.lng, drop_lat: dCoords?.lat, drop_lng: dCoords?.lng, stops: validStops, promo_code: promoCode, ride_type: rType, rental_hours: hrs, rider_id: user?.id, meta_json: estMeta });
      const estList = res.data.estimates || [], scope = res.data.ride_scope || 'LOCAL';
      setRouteCoords(res.data.route_coords); setRideScope(scope); setActiveDistrict(res.data.active_district || '');
      setTripMeta({ km: res.data.distance_km, min: res.data.duration_min, promoValid: res.data.promo_valid, surgeMult: res.data.surge_multiplier, surgeLabel: res.data.surge_label, addonsCost: res.data.addons_cost || 0 });
      setEstimates(estList);
      let nextV = scope === 'INTERCITY' && !String(vType).endsWith('_IC') ? (vType === 'PREMIUM' ? 'CAR_IC' : `${vType}_IC`) : vType;
      if (!estList.find((e) => e.vehicle_type === nextV)) nextV = estList[0]?.vehicle_type || 'CAR';
      setSelectedVehicle(nextV); loadNearby(pCoords.lat, pCoords.lng, nextV);
    } catch { Alert.alert('Error', 'Could not load route'); }
    setLoading(false);
  };

  const confirmAndRequestRide = async () => {
    if (activeRide) { setStage('ACTIVE'); return Alert.alert('Active Ride', 'You already have an active ride.'); }
    if (completedReceipt?.payment_method !== 'CASH' && completedReceipt?.payment_status === 'PENDING') return Alert.alert('Payment Pending', 'Complete pending ride payment first.');
    const finalPickup = centerTemp || pickup, chosen = estimates.find((e) => e.vehicle_type === selectedVehicle), validStops = stops.filter((s) => s.lat && s.lng);
    setPickup(finalPickup); setLoading(true);
    try {
      const meta = rideType === 'RENTAL' ? { rental_hours: rentalHours, included_km: rentalHours * 15, stops: validStops }
        : rideType === 'PARCEL' ? { ...(parcelMeta || {}), stops: validStops }
        : rideType === 'AMBULANCE' ? { ...(ambMeta || {}), hospital_name: ambMeta?.hospital?.name || null, stops: validStops }
        : rideType === 'TRUCK' ? { ...(truckMeta || {}), stops: validStops }
        : { stops: validStops };
      const res = await axios.post(`${API}/api/rides/request`, {
        vehicle_type: selectedVehicle, ride_scope: rideScope,
        pickup_lat: finalPickup.lat, pickup_lng: finalPickup.lng, pickup_address: pickupAddress,
        drop_lat: drop?.lat || finalPickup.lat, drop_lng: drop?.lng || finalPickup.lng, drop_address: dropAddress,
        estimated_fare: chosen?.estimated_fare || 0, payment_method: paymentMethod, promo_code: promoCode,
        ride_type: rideType, meta_json: meta, is_bidding: isBidding
      }, { headers: { Authorization: `Bearer ${token}` } });
      setActiveRide(res.data.ride); setStage('ACTIVE');
    } catch (err) { Alert.alert('Notice', err.response?.data?.error || 'Request failed'); }
    setLoading(false);
  };

  const acceptDriverBid = async (bidId) => { if (!activeRide) return; setLoading(true); try { const res = await axios.post(`${API}/api/rides/${activeRide.id}/accept-bid`, { bid_id: bidId }, { headers: { Authorization: `Bearer ${token}` } }); setActiveRide(res.data.ride); setIncomingBids([]); } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Could not accept bid'); } setLoading(false); };
  const respondFareProposal = async (accept) => { if (!activeRide) return; setLoading(true); try { const res = await axios.post(`${API}/api/rides/${activeRide.id}/respond-fare`, { accept }, { headers: { Authorization: `Bearer ${token}` } }); setActiveRide((prev) => ({ ...(prev || {}), ...res.data.ride })); setFareProposal(null); showToast(accept ? 'Fare Accepted' : 'Fare Kept', accept ? `New Fare: BDT ${res.data.ride?.estimated_fare}` : 'Previous fare retained', accept ? 'checkmark-circle' : 'close-circle'); } catch { Alert.alert('Error', 'Action failed'); } setLoading(false); };
  const retryFindDriver = async () => { if (!activeRide) return; setLoading(true); try { const res = await axios.post(`${API}/api/rides/${activeRide.id}/retry`, {}, { headers: { Authorization: `Bearer ${token}` } }); setActiveRide(res.data.ride); setSearchElapsed(0); } catch {} setLoading(false); };
  const cancelWithReason = async (reason) => { if (!activeRide) return; setLoading(true); try { await axios.post(`${API}/api/rides/${activeRide.id}/cancel`, { reason }, { headers: { Authorization: `Bearer ${token}` } }); resetToHome(); } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Cancel failed'); } setLoading(false); };
  const submitReview = async () => { if (revRating > 0 && completedReceipt?.id) { try { await axios.post(`${API}/api/rides/${completedReceipt.id}/review`, { rating: revRating, tags: revTags.join(', '), comment: revComment }, { headers: { Authorization: `Bearer ${token}` } }); } catch {} } setCompletedReceipt(null); resetToHome(); };
  const openRiderNavigation = () => { if (!activeRide) return; if (['ACCEPTED', 'ARRIVED'].includes(activeRide.status)) Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${activeRide.pickup_lat},${activeRide.pickup_lng}`); else { const stList = Array.isArray(activeRide.meta_json?.stops) ? activeRide.meta_json.stops : [], wp = stList.map((s) => `${s.lat},${s.lng}`).join('|'); Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${activeRide.drop_lat},${activeRide.drop_lng}${wp ? `&waypoints=${encodeURIComponent(wp)}` : ''}`); } };

  const qrSrc = completedReceipt?.payment_method === 'BANGLA_QR' ? (completedReceipt?.driver_qr || pubSettings.bangla_qr_url) : completedReceipt?.payment_method === 'BKASH' ? (completedReceipt?.driver_bkash ? null : pubSettings.bkash_qr_url) : completedReceipt?.payment_method === 'NAGAD' ? (completedReceipt?.driver_nagad ? null : pubSettings.nagad_qr_url) : null;
  const personalPayNumber = completedReceipt?.payment_method === 'BKASH' ? (completedReceipt?.driver_bkash || pubSettings.bkash_merchant || '') : completedReceipt?.payment_method === 'NAGAD' ? (completedReceipt?.driver_nagad || pubSettings.nagad_merchant || '') : '';
  const copyPayNumber = async () => { if (!personalPayNumber) return; await Clipboard.setStringAsync(String(personalPayNumber)); setCopiedNum(true); setTimeout(() => setCopiedNum(false), 3000); showToast('Copied', personalPayNumber, 'copy', '#A3E635'); };
  const saveBase64ToGallery = async (b64) => { const file = new File(Paths.cache, `zoddir_qr_${Date.now()}.jpg`); file.create({ overwrite: true }); file.write(b64, { encoding: 'base64' }); try { const perm = await MediaLibrary.requestPermissionsAsync(true); if (perm.granted) { await MediaLibrary.saveToLibraryAsync(file.uri); return Alert.alert('Saved to Gallery', 'QR saved!'); } } catch {} if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri); };
  const handleDownloadOrShareQr = async () => { if (!qrSrc) return; try { if (qrSrc.startsWith('http')) { const resp = await fetch(qrSrc), blob = await resp.blob(), reader = new FileReader(); reader.onloadend = async () => { try { await saveBase64ToGallery(String(reader.result).split(',')[1]); } catch { Linking.openURL(qrSrc); } }; reader.readAsDataURL(blob); } else if (qrSrc.startsWith('data:')) await saveBase64ToGallery(qrSrc.split(',')[1]); } catch { if (qrSrc.startsWith('http')) Linking.openURL(qrSrc); } };

  if (showSplash || !authLoaded) return <SplashScreen onFinish={() => setShowSplash(false)} isDriver={false} />;

  if (!user) {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff', paddingBottom: BOT_PAD }}>
        <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
        <View style={styles.welcomeBanner}><ZoddirLogo size={84} /><Text style={{ color: '#00D2B8', fontSize: 12, fontWeight: '700', marginTop: 4 }}>{t.tagline}</Text></View>
        <ScrollView style={{ padding: 24 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
          <Text style={{ fontSize: 24, fontWeight: '800', color: '#0F172A', marginBottom: 16 }}>{t.welcome}</Text>
          {isRegister && (<><TextInput style={styles.authInput} placeholder={t.fullName} value={name} onChangeText={setName} /><TextInput style={styles.authInput} placeholder={bn ? 'ইমেইল ঠিকানা' : 'Email Address'} keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} /></>)}
          <View style={styles.phoneRow}><TouchableOpacity style={styles.flagBox} onPress={() => setCountryModal(true)}><Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>{country.flag} {country.code} ▾</Text></TouchableOpacity><TextInput style={[styles.authInput, { flex: 1, marginBottom: 0 }]} placeholder={t.mobilePh} keyboardType="phone-pad" value={phone} onChangeText={setPhone} /></View>
          <TextInput style={[styles.authInput, { marginTop: 12 }]} placeholder={t.passPh} secureTextEntry value={password} onChangeText={setPassword} />
          {!isRegister && <TouchableOpacity onPress={() => setForgotOpen(true)} style={{ alignSelf: 'flex-end', marginBottom: 8 }}><Text style={{ color: '#00D2B8', fontWeight: '700', fontSize: 13 }}>{t.forgotPass}</Text></TouchableOpacity>}
          <TouchableOpacity style={styles.navyBtn} onPress={handleAuth} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{isRegister ? t.createAcc : t.continueBtn}</Text>}</TouchableOpacity>
          <View style={styles.orRow}><View style={styles.orLine} /><Text style={{ color: '#94a3b8', fontSize: 12, fontWeight: '700' }}>or</Text><View style={styles.orLine} /></View>
          <TouchableOpacity style={styles.googleBtn} onPress={() => handleGoogleAuth(false)} disabled={loading}><View style={styles.googleG}><Text style={{ fontWeight: '900', fontSize: 15, color: '#EA4335' }}>G</Text></View><Text style={{ fontWeight: '800', fontSize: 15, color: '#0F172A' }}>{bn ? 'Google দিয়ে চালিয়ে যান' : 'Continue with Google'}</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { if (isRegister) setIsRegister(false); else handleGoogleAuth(true); }} style={{ marginTop: 18, alignItems: 'center', marginBottom: 30 }}><Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 14 }}>{isRegister ? t.haveAcc : t.newAcc}</Text></TouchableOpacity>
        </ScrollView>
        <Modal visible={gFinishModal} transparent animationType="slide"><View style={styles.modalBg}><View style={[styles.cancelCard, { borderRadius: 24, margin: 16 }]}><Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A' }}>{bn ? 'আপনার তথ্য সম্পূর্ণ করুন' : 'Complete Your Profile'}</Text>{!!gEmail && <Text style={{ fontSize: 12, color: '#059669', fontWeight: '800', marginTop: 4 }}>{gEmail}</Text>}<TextInput style={[styles.authInput, { marginTop: 10 }]} placeholder={t.fullName} value={gName} onChangeText={setGName} /><View style={[styles.phoneRow, { marginBottom: 10 }]}><TouchableOpacity style={styles.flagBox} onPress={() => setCountryModal(true)}><Text style={{ fontSize: 14, fontWeight: '800' }}>{country.flag} {country.code}</Text></TouchableOpacity><TextInput style={[styles.authInput, { flex: 1, marginBottom: 0 }]} placeholder={t.mobilePh} keyboardType="phone-pad" value={gPhone} onChangeText={setGPhone} /></View><TouchableOpacity style={styles.navyBtn} onPress={submitGoogleFinish} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{bn ? 'সম্পন্ন করুন' : 'Finish Sign Up'}</Text>}</TouchableOpacity><TouchableOpacity style={{ padding: 10, alignItems: 'center' }} onPress={() => setGFinishModal(false)}><Text style={{ fontWeight: '700', color: '#64748b' }}>Cancel</Text></TouchableOpacity></View></View></Modal>
        <Modal visible={countryModal} transparent animationType="slide"><View style={styles.modalBg}><View style={styles.cancelCard}><Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 10 }}>{t.selectCountry}</Text><ScrollView style={{ maxHeight: 320 }}>{COUNTRIES.map((c) => <TouchableOpacity key={c.code} style={styles.reasonRow} onPress={() => { setCountry(c); setCountryModal(false); }}><Text style={{ fontSize: 16, fontWeight: '700' }}>{c.flag}  {c.name} ({c.code})</Text></TouchableOpacity>)}</ScrollView><TouchableOpacity style={[styles.navyBtn, { marginTop: 10 }]} onPress={() => setCountryModal(false)}><Text style={styles.navyBtnTxt}>Close</Text></TouchableOpacity></View></View></Modal>
        <Modal visible={forgotOpen} transparent animationType="slide"><View style={styles.modalBg}><View style={styles.cancelCard}>
        <Text style={{ fontSize: 20, fontWeight: '800', marginBottom: 10 }}>{t.resetTitle}</Text>
        <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
          <TouchableOpacity onPress={() => { setFMode('WA'); setFSent(false); }} style={{ flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: fMode === 'WA' ? '#059669' : '#E2E8F0', alignItems: 'center' }}><Text style={{ color: fMode === 'WA' ? '#fff' : '#0F172A', fontWeight: '800', fontSize: 12 }}>💬 WhatsApp OTP</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => { setFMode('EMAIL'); setFSent(false); }} style={{ flex: 1, paddingVertical: 8, borderRadius: 10, backgroundColor: fMode === 'EMAIL' ? '#0F172A' : '#E2E8F0', alignItems: 'center' }}><Text style={{ color: fMode === 'EMAIL' ? '#fff' : '#0F172A', fontWeight: '800', fontSize: 12 }}>✉️ Email</Text></TouchableOpacity>
        </View>
        {fMode === 'WA' ? (
          <TextInput style={styles.authInput} placeholder={t.mobilePh} keyboardType="phone-pad" value={fPhone} onChangeText={setFPhone} />
        ) : (
          <TextInput style={styles.authInput} placeholder="Email" keyboardType="email-address" autoCapitalize="none" value={fEmail} onChangeText={setFEmail} />
        )}
        {!fSent ? (
          <TouchableOpacity style={styles.navyBtn} onPress={sendForgotCode} disabled={loading}><Text style={styles.navyBtnTxt}>{t.sendCode}</Text></TouchableOpacity>
        ) : (
          <>
            <TextInput style={styles.authInput} placeholder={t.codePh} keyboardType="number-pad" value={fCode} onChangeText={setFCode} />
            <TextInput style={styles.authInput} placeholder={t.newPassPh} secureTextEntry value={fNewPass} onChangeText={setFNewPass} />
            <TouchableOpacity style={styles.navyBtn} onPress={submitResetPassword} disabled={loading}><Text style={styles.navyBtnTxt}>{t.resetBtn}</Text></TouchableOpacity>
          </>
        )}
        <TouchableOpacity style={{ padding: 12, alignItems: 'center' }} onPress={() => setForgotOpen(false)}><Text style={{ fontWeight: '700' }}>Close</Text></TouchableOpacity>
      </View></View></Modal>
      </View>
    );
  }
  const displayFare = activeRide ? (Number(activeRide.final_fare) > 0 ? activeRide.final_fare : activeRide.estimated_fare) : 0;
  const filteredEstimates = estimates.filter((e) => {
    const vt = String(e.vehicle_type || '').toUpperCase();
    if (rideType === 'RENTAL') return ['CAR', 'PREMIUM', 'XL'].includes(vt.replace('_IC', ''));
    if (rideType === 'PARCEL') return ['BIKE', 'CAR'].includes(vt.replace('_IC', ''));
    if (rideType === 'AMBULANCE') return vt.startsWith('AMB_');
    if (rideType === 'TRUCK') return vt.startsWith('TRK_');
    return !vt.startsWith('AMB_') && !vt.startsWith('TRK_');
  });
  const timerTxt = `${String(Math.floor(tripSec / 60)).padStart(2, '0')}:${String(tripSec % 60).padStart(2, '0')}`;

  if (stage === 'PLAN') {
    const planTitle = rideType === 'PARCEL' ? t.parcelDest : rideType === 'AMBULANCE' ? (bn ? 'অ্যাম্বুলেন্স রুট' : 'Ambulance Route') : rideType === 'TRUCK' ? (bn ? 'ট্রাক / মালামাল রুট' : 'Truck Route') : rideType === 'RENTAL' ? `Rental (${rentalHours} hr)` : t.planRide;
    return (
      <View style={[styles.fullWhite, { paddingTop: TOP_PAD, paddingBottom: BOT_PAD }]}>
        <StatusBar barStyle="dark-content" />
        <View style={styles.planHeader}>
          <TouchableOpacity onPress={() => { clearSearchPlan(); setRideType('RIDE'); setStage('MAIN'); }}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
          <Text style={{ fontSize: 20, fontWeight: '800', color: '#0F172A' }}>{planTitle}</Text>
          <TouchableOpacity style={styles.addStopTopBtn} onPress={addStopSlot}><Ionicons name="add" size={18} color="#0F172A" /><Text style={{ fontSize: 11, fontWeight: '800', color: '#0F172A' }}>Stop ({stops.length}/5)</Text></TouchableOpacity>
        </View>
        <View style={styles.planInputBox}>
          <View style={styles.planRow}><View style={styles.dotTeal} /><TextInput style={styles.planInput} value={pickupQuery} onFocus={() => setActiveField('PICKUP')} onChangeText={(tx) => searchPlace(tx, 'PICKUP')} placeholder={t.pickupPh} />{!!pickupQuery && <TouchableOpacity onPress={() => { setPickupQuery(''); setActiveField('PICKUP'); setSearchResults([]); }}><Ionicons name="close-circle" size={18} color="#94a3b8" /></TouchableOpacity>}</View>
          {stops.map((st, idx) => (
            <View key={idx}><View style={{ height: 1, backgroundColor: '#e2e8f0', marginLeft: 24, marginVertical: 5 }} /><View style={styles.planRow}><View style={styles.stopBadgeSmall}><Text style={{ color: '#A3E635', fontSize: 10, fontWeight: '900' }}>{idx + 1}</Text></View><TextInput style={styles.planInput} value={st.query} onFocus={() => setActiveField(`STOP_${idx}`)} onChangeText={(tx) => searchPlace(tx, `STOP_${idx}`)} placeholder={`Stop ${idx + 1}`} /><TouchableOpacity onPress={() => removeStopSlot(idx)}><Ionicons name="close" size={18} color="#e11d48" /></TouchableOpacity></View></View>
          ))}
          <View style={{ height: 1, backgroundColor: '#e2e8f0', marginLeft: 24, marginVertical: 6 }} />
          <View style={styles.planRow}><View style={styles.sqNavy} /><TextInput style={styles.planInput} value={dropQuery} onFocus={() => setActiveField('DROP')} onChangeText={(tx) => searchPlace(tx, 'DROP')} placeholder={t.whereTo} autoFocus />{!!dropQuery && <TouchableOpacity onPress={() => { setDropQuery(''); setDrop(null); setDropAddress(''); setActiveField('DROP'); setSearchResults([]); }}><Ionicons name="close-circle" size={18} color="#94a3b8" /></TouchableOpacity>}</View>
        </View>
        <ScrollView style={{ flex: 1, paddingHorizontal: 18, marginTop: 8 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
          <TouchableOpacity style={styles.setMapRow} onPress={() => { const b = activeField === 'PICKUP' ? pickup : (drop || pickup); const l = activeField === 'PICKUP' ? pickupAddress : (dropAddress || pickupAddress); setCenterTemp(b); setMapPinLabel(l); setStage('PICK_ON_MAP'); }}>
            <View style={[styles.placeIcon, { backgroundColor: '#0F172A' }]}><Ionicons name="pin" size={18} color="#00D2B8" /></View>
            <Text style={{ fontWeight: '800', fontSize: 15, color: '#0F172A', flex: 1 }}>{bn ? 'ম্যাপে লোকেশন সেট করুন' : 'Set location on map'}</Text>
            <Ionicons name="chevron-forward" size={18} color="#64748b" />
          </TouchableOpacity>
          {searchingPlaces && <View style={{ flexDirection: 'row', gap: 8, paddingVertical: 10, alignItems: 'center' }}><ActivityIndicator color="#00D2B8" /><Text style={{ color: '#64748b' }}>{t.searchingPlaces}</Text></View>}
          {searchResults.map((item, i) => (
            <TouchableOpacity key={i} style={styles.placeRow} onPress={() => applySelectedLocation({ lat: item.lat, lng: item.lng }, item.name)}>
              <View style={styles.placeIcon}><Ionicons name="location" size={18} color="#0F172A" /></View>
              <View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 15 }}>{item.name}</Text><Text style={{ color: '#64748b', fontSize: 12 }} numberOfLines={1}>{item.subtitle}</Text></View>
              <Text style={{ fontSize: 12, color: '#00D2B8', fontWeight: '800' }}>{calcKm(pickup.lat, pickup.lng, item.lat, item.lng)} km</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    );
  }

  if (stage === 'PICK_ON_MAP') {
    return (
      <View style={{ flex: 1, backgroundColor: '#fff' }}>
        <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />
        <LeafletMap pickup={activeField === 'PICKUP' ? pickup : (drop || pickup)} confirmMode={true} pinLabel={activeField === 'PICKUP' ? 'PICKUP SPOT' : activeField.startsWith('STOP') ? 'STOP POINT' : 'DROP SPOT'} recenterCount={recenterCount} onCenterChange={(c) => { setCenterTemp(c); reverseGeo(c.lat, c.lng, setMapPinLabel); }} />
        <View style={[styles.mapTopBar, { top: TOP_PAD }]}><TouchableOpacity style={styles.roundBtn} onPress={() => setStage('PLAN')}><Ionicons name="arrow-back" size={22} color="#0F172A" /></TouchableOpacity><TouchableOpacity style={styles.roundBtn} onPress={() => { fetchGPS(); setRecenterCount((c) => c + 1); }}><Ionicons name="locate" size={22} color="#0F172A" /></TouchableOpacity></View>
        <View style={[styles.zoddirSheet, { paddingBottom: Math.max(insets.bottom + 14, 22) }]}>
          <View style={styles.sheetHandle} /><Text style={styles.sheetTitle}>{activeField === 'PICKUP' ? 'Set your pickup' : 'Set your destination'}</Text>
          <View style={styles.pinAddressBox}><View style={styles.sqNavy} /><Text style={{ flex: 1, fontWeight: '700', color: '#0F172A' }} numberOfLines={1}>{mapPinLabel}</Text></View>
          <TouchableOpacity style={styles.navyBtn} onPress={() => applySelectedLocation(centerTemp || pickup, mapPinLabel)}><Text style={styles.navyBtnTxt}>Confirm location</Text></TouchableOpacity>
        </View>
      </View>
    );
  }

  if (stage === 'CHOOSE' || stage === 'CONFIRM_PICKUP' || (stage === 'ACTIVE' && activeRide)) {
    const validStops = stops.filter((s) => s.lat && s.lng);
    const routeFitKey = stage === 'ACTIVE' && activeRide ? `ACT_${activeRide.id}_${activeRide.status}_${activeRide.drop_lat}_${activeRide.drop_lng}_${validStops.length}` : drop ? `CH_${pickup.lat}_${pickup.lng}_${drop.lat}_${drop.lng}_${validStops.length}` : '';
    const showDhakaWarn = stage === 'CHOOSE' && rideType === 'TRUCK' && isDhakaBigTruckRestricted(selectedVehicle, pickup, drop, pickupAddress, dropAddress);

    return (
      <View style={{ flex: 1, backgroundColor: '#fff' }}>
        <StatusBar barStyle="dark-content" translucent backgroundColor="transparent" />
        <LeafletMap
            pickup={pickup}
            drop={drop}
            stops={validStops}
            driverLoc={driverLoc || (activeRide?.driver_lat && activeRide?.driver_lng ? { lat: Number(activeRide.driver_lat), lng: Number(activeRide.driver_lng) } : null)}
            driverName={activeRide?.driver_name || ''}
            nearbyDrivers={nearbyDrivers}
            routeCoords={routeCoords}
            routeFitKey={routeFitKey}
            recenterCount={recenterCount}
            confirmMode={stage === 'CONFIRM_PICKUP'}
            vehicle_type={activeRide?.vehicle_type || selectedVehicle}
            etaText={tripMeta ? `${tripMeta.min} min • ${tripMeta.km} km` : ''}
            onCenterChange={(c) => { if (stage === 'CONFIRM_PICKUP') { setCenterTemp(c); reverseGeo(c.lat, c.lng, setPickupAddress); } }}
          />

        {toast && <View style={[styles.customToast, { top: TOP_PAD + 54 }]}><View style={styles.toastIconCircle}><Ionicons name={toast.iconName} size={20} color="#0F172A" /></View><View style={{ flex: 1 }}><Text style={{ color: '#fff', fontWeight: '900', fontSize: 13 }}>{toast.title}</Text><Text style={{ color: '#cbd5e1', fontSize: 11 }}>{toast.msg}</Text></View></View>}

        <View style={[styles.mapTopBar, { top: TOP_PAD }]}>
          <TouchableOpacity style={styles.roundBtn} onPress={() => {
            if (activeRide) return showToast('Active Ride', 'Complete or cancel current trip first.', 'alert-circle', '#A3E635');
            if (stage === 'CONFIRM_PICKUP') setStage('CHOOSE');
            else if (stage === 'CHOOSE') setStage('PLAN');
            else { clearSearchPlan(); setStage('MAIN'); }
          }}><Ionicons name="arrow-back" size={22} color="#0F172A" /></TouchableOpacity>
          {stage === 'CHOOSE' && <View style={styles.topRoutePill}><Text style={{ fontSize: 12, fontWeight: '700' }} numberOfLines={1}>{pickupAddress} → {dropAddress} ({nearbyDrivers.length} live)</Text></View>}
          {stage === 'ACTIVE' && (
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {['ACCEPTED', 'ARRIVED', 'STARTED'].includes(activeRide?.status) && <TouchableOpacity style={[styles.topRoutePill, { flex: 0, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#00D2B8' }]} onPress={openRiderNavigation}><Ionicons name="navigate" size={15} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{bn ? 'নেভিগেশন' : 'Navigate'}</Text></TouchableOpacity>}
              <TouchableOpacity style={[styles.topRoutePill, { flex: 0, flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0F172A' }]} onPress={() => setSsModal('SAFETY')}><Ionicons name="shield-checkmark" size={16} color="#00D2B8" /><Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{isTripRecording ? 'REC' : 'Safety'}</Text></TouchableOpacity>
            </View>
          )}
          <TouchableOpacity style={styles.roundBtn} onPress={() => { fetchGPS(); setRecenterCount((c) => c + 1); }}><Ionicons name="locate" size={22} color="#0F172A" /></TouchableOpacity>
        </View>

        {stage === 'CHOOSE' && (
          <View style={[styles.zoddirSheet, { paddingBottom: Math.max(insets.bottom + 14, 22) }]}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{rideScope === 'INTERCITY' ? `Intercity (${activeDistrict} Outer)` : rideType === 'RENTAL' ? `Rentals (${rentalHours} hr)` : rideType === 'AMBULANCE' ? (bn ? 'অ্যাম্বুলেন্স ক্যাটাগরি' : 'Choose Ambulance') : rideType === 'TRUCK' ? (bn ? 'ট্রাক / পিকআপ ক্যাটাগরি' : 'Choose Truck Size') : t.chooseRide}</Text>

            {showDhakaWarn && (
              <View style={[styles.closeWarn, { backgroundColor: '#fef2f2', borderWidth: 1, borderColor: '#fecaca' }]}>
                <Ionicons name="warning" size={16} color="#e11d48" />
                <Text style={{ color: '#be123c', fontSize: 11, fontWeight: '800', flex: 1 }}>ঢাকা শহরে রাত ১০টার আগে ১২ ফুটের বড় ট্রাক প্রবেশ নিষিদ্ধ (রাত ১০টা – সকাল ৬টা খোলা)</Text>
              </View>
            )}
            {tripMeta?.surgeMult > 1 && <View style={styles.surgePill}><Ionicons name="flash" size={13} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 11 }}>{tripMeta.surgeLabel || `${tripMeta.surgeMult}x High Demand`}</Text></View>}

            <ScrollView style={{ maxHeight: 220 }} showsVerticalScrollIndicator={false}>
              {filteredEstimates.map((est) => {
                const active = selectedVehicle === est.vehicle_type, meta = getVehicleMeta(est.vehicle_type, rideType);
                return (
                  <TouchableOpacity key={est.vehicle_type} onPress={() => setSelectedVehicle(est.vehicle_type)} style={[styles.rideOption, active && styles.rideOptionActive]}>
                    <View style={[styles.vehicleImgBox, active && { backgroundColor: '#0F172A' }]}>{meta.mci ? <MaterialCommunityIcons name={meta.icon} size={26} color={active ? '#00D2B8' : '#0F172A'} /> : <Ionicons name={meta.icon} size={26} color={active ? '#00D2B8' : '#0F172A'} />}</View>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>{meta.name}</Text>{meta.badge && <Text style={styles.fasterBadge}>{meta.badge}</Text>}</View>
                      <Text style={{ fontSize: 11, color: '#64748b' }}>{meta.desc}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}><Text style={{ fontSize: 16, fontWeight: '900', color: '#0F172A' }}>BDT {est.estimated_fare}</Text>{est.discount > 0 && <Text style={{ fontSize: 11, color: '#94a3b8', textDecorationLine: 'line-through' }}>BDT {est.original_fare}</Text>}</View>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>

            {tripMeta?.addonsCost > 0 && (
              <View style={{ backgroundColor: '#f0fdfa', padding: 7, borderRadius: 10, borderWidth: 1, borderColor: '#00D2B8', marginBottom: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: '900', color: '#059669', textAlign: 'center' }}>+ Add-ons / Labor Included: BDT {tripMeta.addonsCost}</Text>
              </View>
            )}

            {(rideType === 'TRUCK' || rideType === 'AMBULANCE') && (
              <View style={styles.bidToggleBar}>
                <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A', flex: 1 }}>{isBidding ? (bn ? 'বিডিং মোড চালু (ড্রাইভার ভাড়া অফার করবে)' : 'Driver Bidding Mode ON') : (bn ? 'সরাসরি রাইড-শেয়ারিং রেট (Bidding বন্ধ)' : 'Direct Ride-Sharing Fare')}</Text>
                <Switch value={isBidding} onValueChange={setIsBidding} trackColor={{ true: '#00D2B8' }} />
              </View>
            )}

            <TouchableOpacity style={styles.payBar} onPress={() => { loadSettings(); setModalMode('PAY_WITH'); }}>
              <PaymentLogo method={paymentMethod} size={28} />
              <Text style={{ flex: 1, fontWeight: '700', color: '#0F172A', fontSize: 14 }}>{paymentMethod === 'BANGLA_QR' ? 'Bangla QR' : paymentMethod} {promoCode ? `• ${promoCode}` : ''}</Text>
              <Ionicons name="chevron-forward" size={18} color="#64748b" />
            </TouchableOpacity>
            <TouchableOpacity style={styles.navyBtn} onPress={() => { setCenterTemp(pickup); setStage('CONFIRM_PICKUP'); }}><Text style={styles.navyBtnTxt}>Choose {getVehicleMeta(selectedVehicle, rideType).name}</Text></TouchableOpacity>
          </View>
        )}

        {stage === 'CONFIRM_PICKUP' && (
          <View style={[styles.zoddirSheet, { paddingBottom: Math.max(insets.bottom + 14, 22) }]}>
            <View style={styles.sheetHandle} /><Text style={styles.sheetTitle}>{t.confirmPickup}</Text>
            <Text style={{ textAlign: 'center', color: '#64748b', fontSize: 13, marginBottom: 12 }}>{pickupAddress}</Text>
            <TouchableOpacity style={styles.navyBtn} onPress={confirmAndRequestRide} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{t.confirmBtn}</Text>}</TouchableOpacity>
          </View>
        )}

        {stage === 'ACTIVE' && activeRide && (
          <View style={[styles.zoddirSheet, { paddingBottom: Math.max(insets.bottom + 14, 22) }]}>
            <View style={styles.sheetHandle} />
            {activeRide.status === 'SEARCHING' && (
              activeRide.is_bidding ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 18, fontWeight: '900', textAlign: 'center', color: '#0F172A' }}>{bn ? 'ড্রাইভারদের ভাড়ার অফার (Bids)' : 'Incoming Driver Bids'}</Text>
                  <Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center' }}>Est. ৳{displayFare} • {incomingBids.length} {bn ? 'টি অফার এসেছে' : 'offers received'}</Text>
                  <ProgressBar />
                  <ScrollView style={{ maxHeight: 190 }}>
                    {incomingBids.map((b) => (
                      <View key={b.id} style={styles.bidCard}>
                        <View style={{ flex: 1 }}><Text style={{ fontWeight: '900', fontSize: 14, color: '#0F172A' }}>{b.name} • ★ {b.rating || '5.0'}</Text><Text style={{ fontSize: 11, color: '#64748b' }}>{b.vehicle_model || ''} • {b.plate_number || ''} {b.note ? `• "${b.note}"` : ''}</Text></View>
                        <TouchableOpacity style={styles.acceptBidBtn} onPress={() => acceptDriverBid(b.id)} disabled={loading}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 13 }}>Accept ৳{b.bid_amount}</Text></TouchableOpacity>
                      </View>
                    ))}
                  </ScrollView>
                  <TouchableOpacity style={styles.cancelRedBtn} onPress={() => setCancelStep(1)}><Text style={{ color: '#e11d48', fontWeight: '800' }}>{t.cancelRide}</Text></TouchableOpacity>
                </View>
              ) : (
                <View style={{ gap: 10 }}>
                  {searchElapsed >= 25 ? (
                    <><View style={{ alignItems: 'center', gap: 4 }}><Ionicons name="alert-circle" size={38} color="#f59e0b" /><Text style={{ fontSize: 18, fontWeight: '800', color: '#0F172A' }}>{t.noDriverTitle}</Text><Text style={{ fontSize: 12, color: '#64748b', textAlign: 'center' }}>{t.noDriverSub}</Text></View><TouchableOpacity style={[styles.navyBtn, { backgroundColor: '#00D2B8' }]} onPress={retryFindDriver} disabled={loading}><Text style={[styles.navyBtnTxt, { color: '#0F172A' }]}>{t.findNewDriver}</Text></TouchableOpacity><TouchableOpacity style={styles.cancelRedBtn} onPress={() => setCancelStep(1)}><Text style={{ color: '#e11d48', fontWeight: '800' }}>{t.cancelRide}</Text></TouchableOpacity></>
                  ) : (
                    <><Text style={{ fontSize: 20, fontWeight: '800', textAlign: 'center', color: '#0F172A' }}>{t.rideRequested}</Text><Text style={{ fontSize: 13, color: '#64748b', textAlign: 'center' }}>{t.findingDrivers} ({searchElapsed}s) • BDT {displayFare}</Text><ProgressBar /><View style={styles.detailBox}><Text style={{ fontWeight: '700' }}>{activeRide.pickup_address} → {activeRide.drop_address}</Text></View><TouchableOpacity style={styles.cancelRedBtn} onPress={() => setCancelStep(1)}><Text style={{ color: '#e11d48', fontWeight: '800' }}>{t.cancelRide}</Text></TouchableOpacity></>
                  )}
                </View>
              )
            )}
            {['ACCEPTED', 'ARRIVED', 'STARTED'].includes(activeRide.status) && (
              <View style={{ gap: 8 }}>
                {activeRide.status === 'ACCEPTED' && activeRide.driver_finishing_prev && (
                  <View style={{ backgroundColor: '#0F172A', paddingVertical: 7, paddingHorizontal: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="time" size={16} color="#A3E635" /><Text style={{ color: '#A3E635', fontWeight: '800', fontSize: 12, flex: 1 }}>{bn ? 'ড্রাইভার কাছাকাছি একটি ট্রিপ শেষ করেই আসছেন' : 'Finishing a nearby drop-off first'}</Text>
                  </View>
                )}
                {activeRide.status === 'ARRIVED' ? (
                  <View style={styles.arrivedBanner}><Ionicons name="location-sharp" size={20} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 14 }}>Driver has arrived! (Waiting at pickup)</Text></View>
                ) : (
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontSize: 17, fontWeight: '800', color: '#0F172A' }}>{activeRide.status === 'ACCEPTED' ? t.pickupIn : t.tripInProgress}</Text>{activeRide.status === 'STARTED' && <View style={{ backgroundColor: '#0F172A', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 10 }}><Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 13 }}>{timerTxt}</Text></View>}</View>
                )}
                <View style={styles.liveFareBar}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><PaymentLogo method={activeRide.payment_method} size={26} /><View><Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '700' }}>{bn ? 'ভাড়া' : 'Est. Fare'} ({activeRide.payment_method})</Text><Text style={{ color: '#A3E635', fontSize: 17, fontWeight: '900' }}>BDT {displayFare}</Text></View></View>
                  {tripMeta ? <View style={{ alignItems: 'flex-end' }}><Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 13 }}>{tripMeta.min} min</Text><Text style={{ color: '#cbd5e1', fontSize: 11 }}>{tripMeta.km} km left</Text></View> : null}
                </View>
                {['ACCEPTED', 'ARRIVED'].includes(activeRide.status) && activeRide.ride_pin && <View style={styles.pinBanner}><Text style={{ color: '#cbd5e1', fontSize: 11 }}>{t.tripPinLabel}</Text><Text style={{ color: '#A3E635', fontSize: 24, fontWeight: '900', letterSpacing: 6, marginTop: 2 }}>{activeRide.ride_pin}</Text></View>}
                <View style={styles.tripDetailBox}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}><Text style={{ fontSize: 14, fontWeight: '800', color: '#0F172A' }}>Trip details</Text><TouchableOpacity style={styles.editRoutePill} onPress={openMidTripEditor}><Ionicons name="pencil" size={12} color="#00D2B8" /><Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 11 }}>Edit / Add stops</Text></TouchableOpacity></View>
                  <View style={styles.routeIconRow}><View style={styles.dotTeal} /><Text style={{ fontSize: 12, color: '#475569', flex: 1 }} numberOfLines={1}>{activeRide.pickup_address}</Text></View>
                  {validStops.map((st, i) => <View key={i} style={styles.routeIconRow}><View style={styles.stopBadgeSmall}><Text style={{ color: '#A3E635', fontSize: 9, fontWeight: '900' }}>{i + 1}</Text></View><Text style={{ fontSize: 12, color: '#0F172A', fontWeight: '700', flex: 1 }} numberOfLines={1}>{st.address}</Text></View>)}
                  <View style={styles.routeIconRow}><View style={styles.sqNavy} /><Text style={{ fontSize: 12, color: '#0F172A', fontWeight: '800', flex: 1 }} numberOfLines={1}>{activeRide.drop_address}</Text></View>
                </View>
                <TouchableOpacity style={styles.driverStrip} onPress={() => setModalMode('DRIVER_PROFILE')}>
              {activeRide.driver_avatar ? <Image source={{ uri: activeRide.driver_avatar }} style={styles.drvImg} /> : <View style={styles.drvImgPlaceholder}><Ionicons name="person" size={24} color="#00D2B8" /></View>}
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 15, fontWeight: '800', color: '#0F172A' }}>{activeRide.driver_name} • {activeRide.driver_rating || '4.9'} ★</Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#00D2B8' }}>{activeRide.plate_number}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#94A3B8" />
            </TouchableOpacity>

            {/* Uber-Style Horizontal Action Bar */}
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <TouchableOpacity onPress={() => setCommModal({ visible: true, mode: 'CHAT' })} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#F1F5F9', paddingHorizontal: 14, paddingVertical: 11, borderRadius: 22, borderWidth: 1, borderColor: '#CBD5E1' }}>
                <Ionicons name="chatbubble-ellipses" size={18} color="#00D2B8" />
                <Text style={{ color: '#0F172A', fontWeight: '700', fontSize: 13 }}>{bn ? 'মেসেজ পাঠান...' : 'Send a message...'}</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.callCircle, { backgroundColor: '#6366F1' }]} onPress={() => setCommModal({ visible: true, mode: 'CALL' })}>
                <Ionicons name="call" size={18} color="#FFFFFF" />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.callCircle, { backgroundColor: '#A3E635' }]} onPress={() => Linking.openURL(`tel:${activeRide.driver_phone}`)}>
                <Ionicons name="call" size={18} color="#0F172A" />
              </TouchableOpacity>
              <TouchableOpacity style={[styles.callCircle, { backgroundColor: '#0F172A' }]} onPress={openRiderNavigation}>
                <Ionicons name="navigate" size={18} color="#00D2B8" />
              </TouchableOpacity>
            </View>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  <TouchableOpacity style={[styles.grayPillBtn, { flex: 1 }]} onPress={() => Share.share({ message: `Zoddir Trip: ${activeRide.driver_name} (${activeRide.plate_number})` })}><Ionicons name="share-social" size={16} color="#0F172A" /><Text style={{ fontWeight: '700', fontSize: 13 }}>{t.shareTrip}</Text></TouchableOpacity>
                  {['ACCEPTED', 'ARRIVED'].includes(activeRide.status) && <TouchableOpacity style={[styles.cancelRedBtn, { flex: 1 }]} onPress={() => setCancelStep(1)}><Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 13 }}>{t.cancelRide}</Text></TouchableOpacity>}
                </View>
              </View>
            )}
          </View>
        )}
        {activeRide && (
        <RideCommModal
          visible={commModal.visible}
          mode={commModal.mode}
          incoming={!!commModal.incoming}
          onClose={() => setCommModal({ visible: false, mode: 'CHAT', incoming: false })}
          rideId={activeRide.id}
          role="RIDER"
          peerName={activeRide.driver_name}
          peerAvatar={activeRide.driver_avatar}
          peerPhone={activeRide.driver_phone}
          token={token}
          API={API}
          socket={commSocket}
          lang={lang}
        />
      )}

        <Modal visible={!!fareProposal} transparent animationType="fade">
          <View style={styles.modalBg}><View style={[styles.cancelCard, { padding: 22, borderRadius: 24, margin: 16 }]}>
            <View style={{ alignItems: 'center', marginBottom: 12 }}>
              <View style={[styles.toastIconCircle, { backgroundColor: '#F59E0B' }]}><Ionicons name="cash" size={22} color="#0F172A" /></View>
              <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A', marginTop: 8 }}>{bn ? 'ড্রাইভারের নতুন ভাড়ার প্রস্তাব' : 'Driver Proposed New Fare'}</Text>
              <Text style={{ fontSize: 13, color: '#64748b', textAlign: 'center', marginTop: 4 }}>{bn ? `রুট পরিবর্তনের কারণে নতুন ভাড়া ৳${fareProposal?.proposed_fare} প্রস্তাব করা হয়েছে।` : `Driver proposed BDT ${fareProposal?.proposed_fare}.`}</Text>
              <Text style={{ fontSize: 32, fontWeight: '900', color: '#059669', marginVertical: 8 }}>BDT {fareProposal?.proposed_fare}</Text>
            </View>
            <View style={{ gap: 8 }}>
              <TouchableOpacity style={[styles.navyBtn, { backgroundColor: '#00D2B8' }]} onPress={() => respondFareProposal(true)} disabled={loading}><Text style={[styles.navyBtnTxt, { color: '#0F172A' }]}>{bn ? 'ভাড়া গ্রহণ করুন (Accept)' : 'Accept New Fare'}</Text></TouchableOpacity>
              <TouchableOpacity style={styles.cancelRedBtn} onPress={() => respondFareProposal(false)} disabled={loading}><Text style={{ color: '#e11d48', fontWeight: '800' }}>{bn ? 'আগের ভাড়া বহাল রাখুন' : 'Decline'}</Text></TouchableOpacity>
            </View>
          </View></View>
        </Modal>

        <Modal visible={midTripEditModal} transparent animationType="slide"><View style={styles.modalBg}><View style={[styles.cancelCard, { maxHeight: '85%', paddingBottom: Math.max(insets.bottom + 12, 20) }]}><View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}><Text style={{ fontSize: 18, fontWeight: '800' }}>Edit destination / stops</Text><TouchableOpacity onPress={() => setMidTripEditModal(false)}><Ionicons name="close" size={24} /></TouchableOpacity></View><ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" keyboardDismissMode="none"><Text style={styles.lbl}>Destination</Text><TextInput style={styles.authInput} value={midDropQuery} onFocus={() => setMidActiveField('MID_DROP')} onChangeText={(tx) => searchPlace(tx, 'MID_DROP')} placeholder="Change destination" />{midStops.map((st, i) => <View key={i} style={{ marginBottom: 8 }}><Text style={styles.lbl}>Stop {i + 1}</Text><View style={{ flexDirection: 'row', gap: 8 }}><TextInput style={[styles.authInput, { flex: 1, marginBottom: 0 }]} value={st.query} onFocus={() => setMidActiveField(`MID_STOP_${i}`)} onChangeText={(tx) => searchPlace(tx, `MID_STOP_${i}`)} placeholder={`Stop ${i + 1}`} /><TouchableOpacity style={styles.removeStopBtn} onPress={() => setMidStops(midStops.filter((_, idx) => idx !== i))}><Ionicons name="trash" size={18} color="#e11d48" /></TouchableOpacity></View></View>)}{midStops.length < 5 && <TouchableOpacity style={styles.addStopBtn} onPress={() => setMidStops([...midStops, { lat: null, lng: null, address: '', query: '' }])}><Ionicons name="add" size={18} color="#00D2B8" /><Text style={{ fontWeight: '800', color: '#00D2B8' }}>Add a stop (+)</Text></TouchableOpacity>}{searchResults.map((item, i) => <TouchableOpacity key={i} style={styles.placeRow} onPress={() => applySelectedLocation({ lat: item.lat, lng: item.lng }, item.name)}><View style={styles.placeIcon}><Ionicons name="location" size={16} color="#0F172A" /></View><View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 14 }}>{item.name}</Text><Text style={{ color: '#64748b', fontSize: 11 }}>{item.subtitle}</Text></View></TouchableOpacity>)}<TouchableOpacity style={[styles.navyBtn, { marginTop: 14 }]} onPress={previewMidTripChanges} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>Done (Recalculate Price)</Text>}</TouchableOpacity></ScrollView></View></View></Modal>
        <Modal visible={!!priceChangeConfirm} transparent animationType="fade"><View style={styles.modalBg}><View style={[styles.cancelCard, { padding: 22, borderRadius: 24, margin: 16 }]}><Text style={{ fontSize: 22, fontWeight: '900', marginBottom: 8 }}>Your price has changed</Text><Text style={{ fontSize: 14, color: '#475569' }}>New estimated price: <Text style={{ fontWeight: '900', color: '#0F172A' }}>BDT {priceChangeConfirm?.newFare}</Text></Text><View style={{ gap: 8, marginTop: 16 }}><TouchableOpacity style={styles.navyBtn} onPress={confirmMidTripUpdate} disabled={loading}><Text style={styles.navyBtnTxt}>Confirm</Text></TouchableOpacity><TouchableOpacity style={[styles.grayPillBtn, { paddingVertical: 14 }]} onPress={() => setPriceChangeConfirm(null)}><Text style={{ fontWeight: '800' }}>Cancel</Text></TouchableOpacity></View></View></View></Modal>
        <Modal visible={cancelStep > 0} transparent animationType="slide"><View style={styles.modalBg}><View style={[styles.cancelCard, { paddingBottom: Math.max(insets.bottom + 12, 20) }]}>{cancelStep === 1 ? (<><Text style={{ fontSize: 20, fontWeight: '800', marginBottom: 10 }}>{t.cancelQ}</Text><TouchableOpacity style={styles.cancelRedBtn} onPress={() => setCancelStep(2)}><Text style={{ color: '#e11d48', fontWeight: '800' }}>{t.yesCancel}</Text></TouchableOpacity><TouchableOpacity style={{ padding: 14, alignItems: 'center' }} onPress={() => setCancelStep(0)}><Text style={{ fontWeight: '800' }}>{t.noBtn}</Text></TouchableOpacity></>) : (<><Text style={{ fontSize: 18, fontWeight: '800', marginBottom: 12 }}>{t.whyCancel}</Text>{['Wait time too long', 'Driver asked to cancel', 'Other'].map((r) => <TouchableOpacity key={r} style={styles.reasonRow} onPress={() => cancelWithReason(r)}><Text style={{ fontWeight: '600' }}>{r}</Text></TouchableOpacity>)}<TouchableOpacity style={[styles.navyBtn, { marginTop: 12 }]} onPress={() => setCancelStep(0)}><Text style={styles.navyBtnTxt}>{t.keepRide}</Text></TouchableOpacity></>)}</View></View></Modal>
        <AccountModal visible={!!modalMode} mode={modalMode} onClose={() => setModalMode(null)} user={user} token={token} API={API} onUpdateUser={(u) => { setUser(u); saveSession(token, u); }} onLogout={clearSession} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} promoCode={promoCode} setPromoCode={(c) => { setPromoCode(c); if (drop) openChooseRide(pickup, drop, dropAddress); }} driverInfo={activeRide} lang={lang} setLang={setLang} pubSettings={pubSettings} />
        <SupportAndSafetyModal visible={!!ssModal} mode={ssModal} onClose={() => setSsModal(null)} token={token} API={API} lang={lang} recordOnTrip={recordOnTrip} setRecordOnTrip={setRecordOnTrip} savedTripAudioUri={savedTripAudioUri} />
      </View>
    );
  }

  const fb = completedReceipt?.meta_json?.fare_breakdown || {};
  const isPayLocked = completedReceipt && completedReceipt.payment_method !== 'CASH' && completedReceipt.payment_status === 'PENDING';

  return (
    <View style={[styles.fullWhite, { paddingTop: TOP_PAD }]}>
      <StatusBar barStyle="dark-content" />

      {mainTab === 'HOME' && (
        <ScrollView style={{ flex: 1, paddingHorizontal: 18 }} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          <View style={styles.homeTop}>
            <TouchableOpacity onPress={fetchGPS} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}><View style={styles.tealDot} /><Text style={{ fontSize: 13, fontWeight: '700', color: '#0F172A' }} numberOfLines={1}>{pickupAddress}</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => setLang(lang === 'en' ? 'bn' : 'en')} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}><Ionicons name="globe-outline" size={18} color="#0F172A" /><Text style={{ fontWeight: '800', fontSize: 12 }}>{lang === 'en' ? 'EN' : 'বাংলা'}</Text></TouchableOpacity>
          </View>
          <View style={styles.modeSwitchRow}>
            <View style={[styles.modeTab, styles.modeTabActive]}><MaterialCommunityIcons name="car-side" size={22} color="#0F172A" /><Text style={{ fontWeight: '900', fontSize: 16 }}>Zoddir</Text></View>
            <TouchableOpacity style={styles.modeTab} onPress={() => setServiceModal('PARCEL')}><Ionicons name="cube" size={20} color="#64748b" /><Text style={{ fontWeight: '700', fontSize: 16, color: '#64748b' }}>{t.parcel}</Text></TouchableOpacity>
            <TouchableOpacity style={styles.modeTab} onPress={() => setServiceModal('RENTAL')}><Ionicons name="time" size={20} color="#64748b" /><Text style={{ fontWeight: '700', fontSize: 16, color: '#64748b' }}>{t.rentals}</Text></TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.wherePill} onPress={() => { clearSearchPlan(); setRideType('RIDE'); setActiveField('DROP'); setStage('PLAN'); }}>
            <Ionicons name="search" size={22} color="#0F172A" /><Text style={{ flex: 1, fontSize: 18, fontWeight: '700', color: '#334155' }}>{t.whereTo}</Text>
            <View style={styles.laterPill}><Ionicons name="calendar" size={14} color="#0F172A" /><Text style={{ fontWeight: '700', fontSize: 12 }}>{t.later}</Text></View>
          </TouchableOpacity>
          <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
            <TouchableOpacity style={[styles.quickModBtn, { borderColor: '#fecdd3', backgroundColor: '#fff1f2' }]} onPress={() => setServiceModal('AMBULANCE')}><MaterialCommunityIcons name="ambulance" size={22} color="#e11d48" /><Text style={styles.quickModTxt}>{bn ? 'অ্যাম্বুলেন্স' : 'Ambulance'}</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.quickModBtn, { borderColor: '#fde68a', backgroundColor: '#fffbeb' }]} onPress={() => setServiceModal('TRUCK')}><MaterialCommunityIcons name="truck-fast" size={22} color="#d97706" /><Text style={styles.quickModTxt}>{bn ? 'ট্রাক / পিকআপ' : 'Truck'}</Text></TouchableOpacity>
            <TouchableOpacity style={[styles.quickModBtn, { borderColor: '#00D2B8', backgroundColor: '#f0fdfa' }]} onPress={() => setBloodModal(true)}><Ionicons name="water" size={22} color="#e11d48" /><Text style={styles.quickModTxt}>{bn ? 'ব্লাড ও হাসপাতাল' : 'Blood Find'}</Text></TouchableOpacity>
          </View>
          <View style={styles.recentBox}>
            {(history.length > 0 ? history.slice(0, 2) : [{ id: 'd1', drop_address: 'Mirpur 10 Metro Station', drop_lat: 23.8069, drop_lng: 90.3687 }, { id: 'd2', drop_address: 'Hazrat Shahjalal Airport', drop_lat: 23.8433, drop_lng: 90.3978 }]).map((item) => (
              <TouchableOpacity key={item.id} style={styles.recentRow} onPress={() => { clearSearchPlan(); setRideType('RIDE'); openChooseRide(pickup, { lat: item.drop_lat, lng: item.drop_lng }, item.drop_address); }}><View style={styles.placeIcon}><Ionicons name="time" size={18} color="#0F172A" /></View><View style={{ flex: 1 }}><Text style={{ fontWeight: '700', fontSize: 15 }} numberOfLines={1}>{item.drop_address}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>Dhaka</Text></View><Ionicons name="chevron-forward" size={18} color="#94a3b8" /></TouchableOpacity>
            ))}
          </View>
          <TouchableOpacity style={[styles.monthlyCard, { marginBottom: Math.max(insets.bottom + 95, 110) }]} onPress={() => setServiceModal('MONTHLY')}>
            <View style={{ flex: 1 }}><Text style={{ color: '#A3E635', fontSize: 18, fontWeight: '900' }}>{t.monthlyTitle}</Text><Text style={{ color: '#cbd5e1', fontSize: 12, marginTop: 4 }}>{t.monthlySub}</Text><Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 13, marginTop: 8 }}>{t.requestMonthly}</Text></View>
            <MaterialCommunityIcons name="van-passenger" size={44} color="#00D2B8" />
          </TouchableOpacity>
        </ScrollView>
      )}

      {mainTab === 'SERVICES' && (
        <ScrollView style={{ flex: 1, paddingHorizontal: 18 }} showsVerticalScrollIndicator={false}>
          <Text style={styles.pageH1}>{t.services}</Text>
          <View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>
            <TouchableOpacity style={styles.srvBig} onPress={() => { clearSearchPlan(); setRideType('RIDE'); setSelectedVehicle('CAR'); setStage('PLAN'); }}><Text style={styles.srvBigTxt}>Zoddir Go</Text><Ionicons name="car-sport" size={38} color="#0F172A" /></TouchableOpacity>
            <TouchableOpacity style={[styles.srvBig, { backgroundColor: '#0F172A' }]} onPress={() => { clearSearchPlan(); setRideType('RIDE'); setSelectedVehicle('XL'); setStage('PLAN'); }}><Text style={[styles.srvBigTxt, { color: '#A3E635' }]}>Zoddir XL</Text><MaterialCommunityIcons name="van-passenger" size={38} color="#00D2B8" /></TouchableOpacity>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
            {[{ title: 'Moto', icon: 'motorbike', mci: true, fn: () => { clearSearchPlan(); setRideType('RIDE'); setSelectedVehicle('BIKE'); setStage('PLAN'); } }, { title: 'CNG', icon: 'rickshaw', mci: true, fn: () => { clearSearchPlan(); setRideType('RIDE'); setSelectedVehicle('CNG'); setStage('PLAN'); } }, { title: 'Premium', icon: 'crown', mci: true, fn: () => { clearSearchPlan(); setRideType('RIDE'); setSelectedVehicle('PREMIUM'); setStage('PLAN'); } }, { title: t.rentals, icon: 'time', fn: () => setServiceModal('RENTAL') }, { title: t.parcel, icon: 'cube', badge: 'PIN Safe', fn: () => setServiceModal('PARCEL') }, { title: 'Monthly', icon: 'calendar', badge: 'Custom', fn: () => setServiceModal('MONTHLY') }].map((s) => (
              <TouchableOpacity key={s.title} style={styles.srvSmall} onPress={s.fn}>{s.badge && <View style={styles.srvBadge}><Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900' }}>{s.badge}</Text></View>}{s.mci ? <MaterialCommunityIcons name={s.icon} size={28} color="#0F172A" /> : <Ionicons name={s.icon} size={28} color="#0F172A" />}<Text style={{ fontWeight: '700', fontSize: 12, color: '#0F172A', marginTop: 6 }}>{s.title}</Text></TouchableOpacity>
            ))}
          </View>
          <Text style={{ fontSize: 15, fontWeight: '900', color: '#0F172A', marginBottom: 10 }}>{bn ? 'জরুরি সেবা, ট্রাক ও হাসপাতাল নেটওয়ার্ক' : 'Emergency, Logistics & Healthcare'}</Text>
          <TouchableOpacity activeOpacity={0.88} style={[styles.premSrvCard, { backgroundColor: '#0F172A', borderColor: '#10B981', marginBottom: 10 }]} onPress={() => setBusModal(true)}>
  <View style={[styles.premIconBox, { backgroundColor: '#10B981' }]}><MaterialCommunityIcons name="bus" size={30} color="#0F172A" /></View>
  <View style={{ flex: 1 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <Text style={{ color: '#fff', fontSize: 16, fontWeight: '900' }}>{bn ? 'লোকাল বাস ট্রিপ (QR)' : 'Local Bus Transit (QR)'}</Text>
      <View style={[styles.premTag, { backgroundColor: '#10B981' }]}><Text style={{ color: '#0F172A', fontSize: 9, fontWeight: '900' }}>৳{walletBal.toFixed(0)}</Text></View>
    </View>
    <Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 3 }}>{bn ? 'লাইভ বাস ম্যাপ · QR স্ক্যান ইন/আউট · ওয়ালেট পেমেন্ট' : 'Live 3D bus map · QR scan in/out · Wallet pay'}</Text>
  </View>
  <Ionicons name="chevron-forward" size={20} color="#10B981" />
</TouchableOpacity>
          <TouchableOpacity activeOpacity={0.88} style={[styles.premSrvCard, { backgroundColor: '#0F172A', borderColor: '#e11d48' }]} onPress={() => setServiceModal('AMBULANCE')}><View style={[styles.premIconBox, { backgroundColor: '#e11d48' }]}><MaterialCommunityIcons name="ambulance" size={30} color="#fff" /></View><View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: '#fff', fontSize: 16, fontWeight: '900' }}>{bn ? 'ইমার্জেন্সি অ্যাম্বুলেন্স' : 'Emergency Ambulance'}</Text><Text style={styles.premTag}>24/7 Fast</Text></View><Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 3 }}>Non-AC, AC, ICU, NICU, Freezing Van • Add-ons & Hospital Link</Text></View><Ionicons name="chevron-forward" size={20} color="#fb7185" /></TouchableOpacity>
          <TouchableOpacity activeOpacity={0.88} style={[styles.premSrvCard, { backgroundColor: '#0F172A', borderColor: '#f59e0b' }]} onPress={() => setServiceModal('TRUCK')}><View style={[styles.premIconBox, { backgroundColor: '#f59e0b' }]}><MaterialCommunityIcons name="truck-fast" size={30} color="#0F172A" /></View><View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: '#fff', fontSize: 16, fontWeight: '900' }}>{bn ? 'ট্রাক ও মালামাল পরিবহন' : 'Truck & Commercial Cargo'}</Text><Text style={[styles.premTag, { backgroundColor: '#A3E635' }]}>9 Sizes</Text></View><Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 3 }}>7ft–23ft Pickup, Covered, Freezer, Dump Truck & Truck Rent</Text></View><Ionicons name="chevron-forward" size={20} color="#fbbf24" /></TouchableOpacity>
          <TouchableOpacity activeOpacity={0.88} style={[styles.premSrvCard, { backgroundColor: '#0F172A', borderColor: '#00D2B8', marginBottom: Math.max(insets.bottom + 100, 115) }]} onPress={() => setBloodModal(true)}><View style={[styles.premIconBox, { backgroundColor: '#00D2B8' }]}><Ionicons name="water" size={30} color="#e11d48" /></View><View style={{ flex: 1 }}><View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: '#fff', fontSize: 16, fontWeight: '900' }}>{bn ? 'ব্লাড ফাইন্ডার ও হাসপাতাল' : 'Blood Finder & Healthcare'}</Text><Text style={[styles.premTag, { backgroundColor: '#00D2B8' }]}>Live</Text></View><Text style={{ color: '#cbd5e1', fontSize: 11, marginTop: 3 }}>Hospital, Caregiver, NGO, Foundation • Blood & Appointments</Text></View><Ionicons name="chevron-forward" size={20} color="#00D2B8" /></TouchableOpacity>
        </ScrollView>
      )}

      {mainTab === 'ACTIVITY' && (
        <ScrollView style={{ flex: 1, paddingHorizontal: 18 }}>
          <Text style={styles.pageH1}>{t.activity}</Text>
          {history.map((h) => <View key={h.id} style={styles.actCard}><View style={styles.placeIcon}><Ionicons name={h.vehicle_type?.includes('BIKE') ? 'bicycle' : 'car-sport'} size={22} color="#0F172A" /></View><View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15 }}>{h.drop_address}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>[{h.ride_type || 'RIDE'} • {h.vehicle_type}] BDT {h.final_fare || h.estimated_fare} • {h.status}</Text></View></View>)}
          {history.length === 0 && <Text style={{ color: '#64748b' }}>{t.noHistory}</Text>}
          <View style={{ height: Math.max(insets.bottom + 95, 110) }} />
        </ScrollView>
      )}

      {mainTab === 'ACCOUNT' && (
        <ScrollView style={{ flex: 1, paddingHorizontal: 18 }}>
          <TouchableOpacity style={styles.accHeader} onPress={() => setModalMode('ACCOUNT')}><View style={{ flex: 1 }}><Text style={{ fontSize: 28, fontWeight: '800' }}>{user.name}</Text><View style={styles.ratingPill}><Ionicons name="star" size={13} /><Text style={{ fontWeight: '700', fontSize: 12 }}>5.0</Text></View></View>{user.avatar_url ? <Image source={{ uri: user.avatar_url }} style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 2, borderColor: '#00D2B8' }} /> : <View style={styles.accAvatar}><Ionicons name="person" size={32} color="#00D2B8" /></View>}</TouchableOpacity>
          <View style={{ flexDirection: 'row', gap: 10, marginVertical: 16 }}><TouchableOpacity style={styles.accTile} onPress={() => setWalletModal(true)}><Ionicons name="wallet" size={22} color="#059669" /><Text style={{ fontWeight: '700', fontSize: 11, marginTop: 4 }}>{t.wallet}</Text><Text style={{ fontWeight: '900', fontSize: 11, color: '#059669', marginTop: 2 }}>৳{walletBal.toFixed(0)}</Text></TouchableOpacity><TouchableOpacity style={styles.accTile} onPress={() => setSsModal('SAFETY')}><Ionicons name="shield-checkmark" size={22} color="#00D2B8" /><Text style={{ fontWeight: '700', fontSize: 11, marginTop: 4 }}>Safety Hub</Text></TouchableOpacity><TouchableOpacity style={styles.accTile} onPress={() => setSsModal('SUPPORT')}><Ionicons name="chatbubbles" size={22} /><Text style={{ fontWeight: '700', fontSize: 11, marginTop: 4 }}>Support</Text></TouchableOpacity><TouchableOpacity style={styles.accTile} onPress={() => setModalMode('ACCOUNT')}><Ionicons name="settings" size={22} /><Text style={{ fontWeight: '700', fontSize: 11, marginTop: 4 }}>{t.settings}</Text></TouchableOpacity></View>
        </ScrollView>
      )}

      <View style={[styles.floatNav, { bottom: Math.max(insets.bottom + 10, 14) }]}>
        {[{ k: 'HOME', lbl: t.home, icon: 'home' }, { k: 'SERVICES', lbl: t.services, icon: 'grid' }, { k: 'ACTIVITY', lbl: t.activity, icon: 'receipt' }, { k: 'ACCOUNT', lbl: t.account, icon: 'person' }].map((tb) => {
          const active = mainTab === tb.k;
          return <TouchableOpacity key={tb.k} style={[styles.navTab, active && styles.navTabActive]} onPress={() => { setMainTab(tb.k); if (tb.k === 'ACTIVITY') loadHistory(); }}><Ionicons name={active ? tb.icon : `${tb.icon}-outline`} size={20} color={active ? '#00D2B8' : '#94a3b8'} /><Text style={{ fontSize: 11, fontWeight: active ? '800' : '600', color: active ? '#fff' : '#94a3b8' }}>{tb.lbl}</Text></TouchableOpacity>;
        })}
      </View>

      <Modal visible={!!completedReceipt} transparent animationType="slide" onRequestClose={() => { if (!isPayLocked) { setCompletedReceipt(null); resetToHome(); } }}>
        <View style={styles.modalBg}><View style={[styles.cancelCard, { borderRadius: 24, margin: 14, maxHeight: '90%' }]}><ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {isPayLocked ? (
            <View style={{ alignItems: 'center', gap: 10 }}>
              <PaymentLogo method={completedReceipt.payment_method} size={52} /><Text style={{ fontSize: 19, fontWeight: '900', textAlign: 'center' }}>{completedReceipt.payment_method === 'BANGLA_QR' ? 'Scan & Pay via Bangla QR' : `Pay to Driver's ${completedReceipt.payment_method}`}</Text><Text style={{ fontSize: 34, fontWeight: '900', color: '#00D2B8' }}>BDT {completedReceipt.final_fare}</Text>
              {(completedReceipt.payment_method === 'BKASH' || completedReceipt.payment_method === 'NAGAD') && <View style={styles.payNumberCard}><Text style={{ fontSize: 24, fontWeight: '900', marginVertical: 6 }}>{personalPayNumber || 'Number not set'}</Text>{!!personalPayNumber && <TouchableOpacity style={[styles.copyNumBtn, copiedNum && { backgroundColor: '#059669' }]} onPress={copyPayNumber}><Ionicons name={copiedNum ? 'checkmark-done' : 'copy'} size={18} color="#fff" /><Text style={{ color: '#fff', fontWeight: '900' }}>{copiedNum ? 'Copied!' : 'Copy Number'}</Text></TouchableOpacity>}</View>}
              {!!qrSrc && <TouchableOpacity onPress={handleDownloadOrShareQr} style={styles.qrFrame}><Image source={{ uri: qrSrc }} style={{ width: 190, height: 190 }} resizeMode="contain" /></TouchableOpacity>}
              <View style={styles.waitConfirmPill}><ActivityIndicator size="small" color="#0F172A" /><Text style={{ fontWeight: '800', fontSize: 12, flex: 1 }}>Waiting for driver confirmation...</Text></View>
            </View>
          ) : (
            <>
              <TouchableOpacity style={{ alignSelf: 'flex-end', padding: 4 }} onPress={() => { setCompletedReceipt(null); resetToHome(); }}><Ionicons name="close-circle" size={28} color="#64748b" /></TouchableOpacity>
              <View style={{ alignItems: 'center', gap: 2 }}><Ionicons name="checkmark-circle" size={44} color="#00D2B8" /><Text style={{ fontSize: 20, fontWeight: '800' }}>{t.tripCompleted}</Text><Text style={{ fontSize: 32, fontWeight: '900' }}>BDT {completedReceipt?.final_fare}</Text></View>
              <View style={styles.breakdownCard}><View style={styles.receiptRow}><Text style={styles.recLbl}>Base Fare</Text><Text style={styles.recVal}>৳{fb.base_fare || 0}</Text></View><View style={styles.receiptRow}><Text style={styles.recLbl}>Distance ({completedReceipt?.actual_distance_km || 0} km)</Text><Text style={styles.recVal}>৳{fb.distance_charge || 0}</Text></View>{Number(fb.addons_cost) > 0 && <View style={styles.receiptRow}><Text style={styles.recLbl}>Add-ons / Labor</Text><Text style={[styles.recVal, { color: '#059669' }]}>+৳{fb.addons_cost}</Text></View>}<View style={[styles.receiptRow, { borderTopWidth: 1, borderColor: '#e2e8f0', marginTop: 4, paddingTop: 6 }]}><Text style={{ fontWeight: '900' }}>Total</Text><Text style={{ fontWeight: '900' }}>BDT {completedReceipt?.final_fare}</Text></View></View>
              <View style={{ flexDirection: 'row', gap: 8, marginVertical: 6, justifyContent: 'center' }}>{[1, 2, 3, 4, 5].map((star) => <TouchableOpacity key={star} onPress={() => setRevRating(star)}><Ionicons name={revRating >= star ? 'star' : 'star-outline'} size={34} color={revRating >= star ? '#f59e0b' : '#cbd5e1'} /></TouchableOpacity>)}</View>
              {revRating > 0 && <TextInput style={styles.authInput} placeholder="Write review..." value={revComment} onChangeText={setRevComment} />}
              <TouchableOpacity style={styles.navyBtn} onPress={submitReview}><Text style={styles.navyBtnTxt}>{revRating > 0 ? 'Submit Review' : t.done}</Text></TouchableOpacity>
            </>
          )}
        </ScrollView></View></View>
      </Modal>

      <ServicesModal visible={!!serviceModal} mode={serviceModal} onClose={() => setServiceModal(null)} user={user} token={token} API={API} pickup={pickup} pickupAddress={pickupAddress} lang={lang} pubSettings={pubSettings}
        onStartRentalBook={(hrs) => { clearSearchPlan(); setRideType('RENTAL'); setRentalHours(hrs); setSelectedVehicle('CAR'); setActiveField('DROP'); setStage('PLAN'); }}
        onStartParcelBook={(meta) => { clearSearchPlan(); setRideType('PARCEL'); setParcelMeta(meta); setSelectedVehicle('BIKE'); setStage('PLAN'); }}
        onStartAmbulanceBook={(meta) => { clearSearchPlan(); setRideType('AMBULANCE'); setAmbMeta(meta); setIsBidding(!!meta.isBidding); setSelectedVehicle('AMB_NON_AC'); if (meta.hospital) openChooseRide(pickup, { lat: meta.hospital.lat, lng: meta.hospital.lng }, meta.hospital.name, 'AMB_NON_AC', 'AMBULANCE', 1, meta); else setStage('PLAN'); }}
        onStartTruckBook={(meta) => { clearSearchPlan(); setRideType('TRUCK'); setTruckMeta(meta); setIsBidding(!!meta.isBidding); setSelectedVehicle('TRK_MINI_OPEN'); setStage('PLAN'); }}
      />
      <BloodHospitalModal visible={bloodModal} onClose={() => setBloodModal(false)} user={user} token={token} API={API} pickup={pickup} lang={lang}
        onQuickParcelTo={(hosp) => { clearSearchPlan(); setPickup({ lat: hosp.lat, lng: hosp.lng }); setPickupAddress(hosp.name); setPickupQuery(hosp.name); setRideType('PARCEL'); setParcelMeta({ direction: 'RECEIVING', recipient_name: user.name, recipient_phone: user.phone, instructions: `Collect blood from ${hosp.name}` }); setSelectedVehicle('BIKE'); setStage('PLAN'); }}
        onQuickAmbulanceTo={(hosp) => { const m = { addons: [], hospital: hosp, isBidding: false }; clearSearchPlan(); setRideType('AMBULANCE'); setAmbMeta(m); setIsBidding(false); openChooseRide(pickup, { lat: hosp.lat, lng: hosp.lng }, hosp.name, 'AMB_NON_AC', 'AMBULANCE', 1, m); }}
      />
      <AccountModal visible={!!modalMode} mode={modalMode} onClose={() => setModalMode(null)} user={user} token={token} API={API} onUpdateUser={(u) => { setUser(u); saveSession(token, u); }} onLogout={clearSession} paymentMethod={paymentMethod} setPaymentMethod={setPaymentMethod} promoCode={promoCode} setPromoCode={setPromoCode} driverInfo={activeRide} lang={lang} setLang={setLang} pubSettings={pubSettings} />
      <WalletModal visible={walletModal} onClose={() => setWalletModal(false)} token={token} API={API} lang={lang} onBalanceUpdated={(b) => setWalletBal(b)} />
<LocalBusModal visible={busModal} onClose={() => setBusModal(false)} token={token} API={API} lang={lang} onOpenWallet={() => setWalletModal(true)} onBalanceUpdated={(b) => setWalletBal(b)} />
      {activeRide && <RideCommModal visible={commModal.visible} mode={commModal.mode} onClose={() => setCommModal({ visible: false, mode: 'CHAT' })} rideId={activeRide.id} role="RIDER" peerName={activeRide.driver_name} peerAvatar={activeRide.driver_avatar} peerPhone={activeRide.driver_phone} token={token} API={API} socket={commSocket} lang={lang} />}
      <SupportAndSafetyModal visible={!!ssModal} mode={ssModal} onClose={() => setSsModal(null)} token={token} API={API} lang={lang} recordOnTrip={recordOnTrip} setRecordOnTrip={setRecordOnTrip} savedTripAudioUri={savedTripAudioUri} />
    </View>
  );
}

export default function App() { return (<SafeAreaProvider><RiderMainApp /></SafeAreaProvider>); }

const styles = StyleSheet.create({
  fullWhite: { flex: 1, backgroundColor: '#fff' }, welcomeBanner: { height: 220, backgroundColor: '#0F172A', justifyContent: 'center', alignItems: 'center', borderBottomLeftRadius: 32, borderBottomRightRadius: 32 },
  authInput: { backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12, marginBottom: 10, fontSize: 14 },
  phoneRow: { flexDirection: 'row', gap: 8, alignItems: 'center' }, flagBox: { backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12 }, lbl: { fontSize: 12, fontWeight: '700', color: '#475569', marginBottom: 4 },
  navyBtn: { backgroundColor: '#0F172A', paddingVertical: 14, borderRadius: 14, alignItems: 'center', marginTop: 8 }, navyBtnTxt: { color: '#00D2B8', fontWeight: '800', fontSize: 15 },
  orRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginVertical: 14 }, orLine: { flex: 1, height: 1, backgroundColor: '#e2e8f0' },
  googleBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, backgroundColor: '#f1f5f9', paddingVertical: 13, borderRadius: 14, borderWidth: 1, borderColor: '#cbd5e1' },
  googleG: { width: 26, height: 26, borderRadius: 13, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 2 },
  homeTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 8 }, tealDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#00D2B8' },
  modeSwitchRow: { flexDirection: 'row', gap: 18, borderBottomWidth: 1, borderColor: '#f1f5f9', marginBottom: 14 },
  modeTab: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingBottom: 10 }, modeTabActive: { borderBottomWidth: 3, borderColor: '#00D2B8' },
  wherePill: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#f1f5f9', padding: 12, borderRadius: 30, marginBottom: 12 },
  laterPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  quickModBtn: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 14, borderWidth: 1.5, gap: 4 }, quickModTxt: { fontSize: 11, fontWeight: '900', color: '#0F172A' },
  recentBox: { borderWidth: 1, borderColor: '#f1f5f9', borderRadius: 16, paddingHorizontal: 12, marginBottom: 14 }, recentRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: '#f8fafc' },
  placeIcon: { width: 38, height: 38, borderRadius: 19, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  monthlyCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#0F172A', padding: 18, borderRadius: 20, borderWidth: 1.5, borderColor: '#00D2B8' },
  pageH1: { fontSize: 30, fontWeight: '800', color: '#0F172A', marginVertical: 12 },
  srvBig: { flex: 1, backgroundColor: '#f1f5f9', padding: 16, borderRadius: 16, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }, srvBigTxt: { fontSize: 16, fontWeight: '800', color: '#0F172A' },
  srvSmall: { width: '31%', backgroundColor: '#f1f5f9', padding: 14, borderRadius: 14, alignItems: 'center' }, srvBadge: { position: 'absolute', top: -6, backgroundColor: '#A3E635', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 8 },
  premSrvCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 20, borderWidth: 1.5, marginBottom: 10, elevation: 4 },
  premIconBox: { width: 52, height: 52, borderRadius: 16, alignItems: 'center', justifyContent: 'center' }, premTag: { backgroundColor: '#fb7185', color: '#0F172A', fontSize: 10, fontWeight: '900', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8 },
  actCard: { flexDirection: 'row', gap: 12, paddingVertical: 14, borderBottomWidth: 1, borderColor: '#f1f5f9' }, accHeader: { flexDirection: 'row', alignItems: 'center', marginTop: 10 },
  ratingPill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#A3E635', alignSelf: 'flex-start', paddingHorizontal: 10, paddingVertical: 3, borderRadius: 12, marginTop: 6 },
  accAvatar: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' }, accTile: { flex: 1, backgroundColor: '#f1f5f9', paddingVertical: 14, borderRadius: 14, alignItems: 'center' },
  floatNav: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', backgroundColor: '#0F172A', borderRadius: 32, padding: 6, elevation: 12 },
  navTab: { flex: 1, alignItems: 'center', paddingVertical: 6, borderRadius: 24 }, navTabActive: { backgroundColor: '#1e293b' },
  planHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 18, marginBottom: 12 },
  addStopTopBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, backgroundColor: '#A3E635', paddingHorizontal: 10, paddingVertical: 6, borderRadius: 14 },
  planInputBox: { marginHorizontal: 18, borderWidth: 2, borderColor: '#0F172A', borderRadius: 16, padding: 12 }, planRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  dotTeal: { width: 10, height: 10, borderRadius: 5, backgroundColor: '#00D2B8' }, sqNavy: { width: 10, height: 10, backgroundColor: '#0F172A' },
  stopBadgeSmall: { width: 18, height: 18, borderRadius: 4, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' }, planInput: { flex: 1, fontSize: 15, fontWeight: '600', paddingVertical: 2 },
  setMapRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: '#e2e8f0' },
  pinAddressBox: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#f1f5f9', padding: 14, borderRadius: 12, marginBottom: 10 },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  mapTopBar: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', zIndex: 10, gap: 8 },
  roundBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', elevation: 6 },
  topRoutePill: { flex: 1, backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 24, elevation: 6 },
  zoddirSheet: { position: 'absolute', bottom: 0, left: 0, right: 0, backgroundColor: '#fff', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 18, paddingTop: 10, elevation: 20 },
  sheetHandle: { width: 40, height: 4, backgroundColor: '#cbd5e1', borderRadius: 4, alignSelf: 'center', marginBottom: 10 },
  sheetTitle: { fontSize: 19, fontWeight: '800', color: '#0F172A', textAlign: 'center', marginBottom: 8 },
  closeWarn: { flexDirection: 'row', gap: 6, backgroundColor: '#ffedd5', padding: 8, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginBottom: 6 },
  surgePill: { flexDirection: 'row', gap: 4, backgroundColor: '#A3E635', alignSelf: 'center', paddingHorizontal: 12, paddingVertical: 4, borderRadius: 12, marginBottom: 8, alignItems: 'center' },
  rideOption: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 14, marginBottom: 6, borderWidth: 2, borderColor: 'transparent' },
  rideOptionActive: { borderColor: '#00D2B8', backgroundColor: '#f0fdfa' },
  vehicleImgBox: { width: 46, height: 46, borderRadius: 12, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  fasterBadge: { backgroundColor: '#A3E635', color: '#0F172A', fontSize: 10, fontWeight: '900', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 6 },
  bidToggleBar: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 12, marginBottom: 6, borderWidth: 1, borderColor: '#e2e8f0' },
  bidCard: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f8fafc', padding: 10, borderRadius: 14, borderWidth: 1.5, borderColor: '#00D2B8', marginBottom: 8 },
  acceptBidBtn: { backgroundColor: '#A3E635', paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10 },
  payBar: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderColor: '#f1f5f9' },
  progTrack: { height: 5, backgroundColor: '#e2e8f0', borderRadius: 4, overflow: 'hidden', marginVertical: 4 }, progFill: { width: 140, height: 5, backgroundColor: '#00D2B8', borderRadius: 4 },
  detailBox: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 12 },
  liveFareBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#0F172A', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 14, borderWidth: 1.5, borderColor: '#00D2B8' },
  pinBanner: { backgroundColor: '#0F172A', padding: 10, borderRadius: 14, alignItems: 'center', borderWidth: 1.5, borderColor: '#00D2B8' },
  arrivedBanner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#A3E635', paddingVertical: 10, paddingHorizontal: 14, borderRadius: 14, elevation: 4 },
  tripDetailBox: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' }, routeIconRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  editRoutePill: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#0F172A', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 14 },
  driverStrip: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#f8fafc', padding: 12, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0' },
  drvImg: { width: 46, height: 46, borderRadius: 23, borderWidth: 2, borderColor: '#00D2B8' }, drvImgPlaceholder: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  callCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  grayPillBtn: { flexDirection: 'row', gap: 6, backgroundColor: '#f1f5f9', paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  cancelRedBtn: { backgroundColor: '#ffe4e6', paddingVertical: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  modalBg: { flex: 1, backgroundColor: 'rgba(0,0,0,0.55)', justifyContent: 'center' }, cancelCard: { backgroundColor: '#fff', borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20 },
  reasonRow: { paddingVertical: 14, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  addStopBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 10 }, removeStopBtn: { backgroundColor: '#fee2e2', paddingHorizontal: 12, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  customToast: { position: 'absolute', left: 18, right: 18, zIndex: 99, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#0F172A', padding: 12, borderRadius: 18, elevation: 12, borderWidth: 1.5, borderColor: '#00D2B8' },
  toastIconCircle: { width: 34, height: 34, borderRadius: 17, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  payNumberCard: { width: '100%', backgroundColor: '#f8fafc', padding: 16, borderRadius: 18, borderWidth: 2, borderColor: '#00D2B8', alignItems: 'center' },
  copyNumBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#0F172A', paddingHorizontal: 20, paddingVertical: 11, borderRadius: 14, marginTop: 6 },
  qrFrame: { padding: 12, backgroundColor: '#fff', borderRadius: 18, borderWidth: 2, borderColor: '#00D2B8', elevation: 4, alignItems: 'center' },
  waitConfirmPill: { flexDirection: 'row', gap: 8, backgroundColor: '#A3E635', paddingHorizontal: 16, paddingVertical: 12, borderRadius: 14, alignItems: 'center', justifyContent: 'center', width: '100%', marginTop: 6 },
  breakdownCard: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginVertical: 8 },
  receiptRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 3 }, recLbl: { fontSize: 12, color: '#475569' }, recVal: { fontSize: 12, fontWeight: '800', color: '#0F172A' }
});