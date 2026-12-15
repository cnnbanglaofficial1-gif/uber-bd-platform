import React, { useState, useEffect, useRef } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Alert, TextInput, Linking, Image, StyleSheet, Animated, Easing } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { WebView } from 'react-native-webview';
import axios from 'axios';

export default function LocalBusModal({ visible, onClose, token, API, lang = 'en', onOpenWallet, onBalanceUpdated }) {
  const bn = lang === 'bn';
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [gps, setGps] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const laserAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (scannerOpen) {
      laserAnim.setValue(0);
      const anim = Animated.loop(
        Animated.sequence([
          Animated.timing(laserAnim, { toValue: 205, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
          Animated.timing(laserAnim, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.quad), useNativeDriver: true })
        ])
      );
      anim.start();
      return () => anim.stop();
    }
  }, [scannerOpen]);
  const [preview, setPreview] = useState(null);
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [expandedBusId, setExpandedBusId] = useState(null);
  const [carePhone, setCarePhone] = useState('09600-000000');
  const [permission, requestPermission] = useCameraPermissions();
  const scanLock = useRef(false);
  const watchSub = useRef(null);
  const headers = { Authorization: `Bearer ${token}` };

  const startFastGps = async () => {
    setGpsBusy(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') { setGpsBusy(false); return; }
      const last = await Location.getLastKnownPositionAsync();
      if (last?.coords) setGps({ lat: last.coords.latitude, lng: last.coords.longitude, acc: Math.round(last.coords.accuracy || 25) });
      const cur = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      if (cur?.coords) setGps({ lat: cur.coords.latitude, lng: cur.coords.longitude, acc: Math.round(cur.coords.accuracy || 15) });
      if (watchSub.current) watchSub.current.remove();
      watchSub.current = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.High, timeInterval: 6000, distanceInterval: 15 },
        (pos) => { if (pos?.coords) setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 15) }); }
      );
    } catch {} finally { setGpsBusy(false); }
  };

  const ensureExactGps = async () => {
    if (gps?.lat && gps?.lng && (gps.acc || 99) <= 60) return gps;
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') throw new Error(bn ? 'লোকেশন পারমিশন দিন!' : 'Please enable location permission!');
    const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.BestForNavigation });
    const fresh = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 15) };
    setGps(fresh);
    return fresh;
  };

  const loadLive = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const [busRes, walRes] = await Promise.all([
        axios.get(`${API}/api/bus/live`, { headers }),
        axios.get(`${API}/api/wallet/status`, { headers }).catch(() => null)
      ]);
      setData(busRes.data);
      if (walRes?.data?.customer_care_phone) setCarePhone(walRes.data.customer_care_phone);
      if (onBalanceUpdated) onBalanceUpdated(Number(busRes.data.balance || 0));
    } catch (e) {
      Alert.alert('Error', e.response?.data?.error || (bn ? 'লোকাল বাস তথ্য লোড করা যায়নি' : 'Failed to load bus data'));
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (visible) {
      setPreview(null); setPin(''); setPinErr(''); setExpandedBusId(null);
      startFastGps();
      loadLive();
    } else if (watchSub.current) {
      watchSub.current.remove(); watchSub.current = null;
    }
    return () => { if (watchSub.current) { watchSub.current.remove(); watchSub.current = null; } };
  }, [visible]);

  const openScanner = async () => {
    try {
      setGpsBusy(true);
      await ensureExactGps();
      setGpsBusy(false);
    } catch (e) {
      setGpsBusy(false);
      return Alert.alert(bn ? 'GPS প্রয়োজন' : 'GPS Required', e.message);
    }
    if (!permission?.granted) {
      const p = await requestPermission();
      if (!p.granted) return Alert.alert('Camera Permission', bn ? 'বাস QR স্ক্যান করতে ক্যামেরার অনুমতি দিন।' : 'Allow camera permission to scan Bus QR.');
    }
    scanLock.current = false;
    setScannerOpen(true);
  };

  const handleQrScanned = async ({ data: qrRaw }) => {
    if (scanLock.current) return;
    scanLock.current = true;
    setScannerOpen(false);
    setLoading(true);
    try {
      const loc = await ensureExactGps();
      if (!data?.active_trip) {
        const res = await axios.post(`${API}/api/bus/scan-in`, { qr_data: qrRaw, lat: loc.lat, lng: loc.lng, accuracy: loc.acc }, { headers });
        Alert.alert(
          bn ? 'ট্রিপ শুরু হয়েছে!' : 'Bus Trip Started!',
          `${res.data.trip.transport_name} (${res.data.trip.plate_number})\n` + (bn ? 'পিকআপ লোকেশন লক হয়েছে। নামার সময় আবার QR স্ক্যান করুন।' : 'Pickup GPS locked. Scan QR again when getting off.')
        );
        loadLive();
      } else {
        const res = await axios.post(`${API}/api/bus/scan-out/preview`, { qr_data: qrRaw, lat: loc.lat, lng: loc.lng }, { headers });
        setPin(''); setPinErr('');
        setPreview({ ...res.data, drop_lat: loc.lat, drop_lng: loc.lng });
      }
    } catch (e) {
      Alert.alert(bn ? 'স্ক্যান ব্যর্থ' : 'Scan Failed', e.response?.data?.error || (bn ? 'QR কোড যাচাই করা যায়নি' : 'Invalid QR code'));
    } finally { setLoading(false); }
  };

  const confirmScanOut = async () => {
    if (!preview) return;
    if (!preview.is_free_grace && preview.fare_amount > 0 && !/^\d{4}$/.test(pin)) {
      return setPinErr(bn ? 'ভাড়া পরিশোধ করতে ৪ ডিজিটের Wallet PIN দিন' : 'Enter your 4-digit Wallet PIN to confirm');
    }
    setLoading(true); setPinErr('');
    try {
      const res = preview.is_forgot_close
        ? await axios.post(`${API}/api/bus/forgot-scan-out`, { trip_id: preview.trip_id, pin }, { headers })
        : await axios.post(`${API}/api/bus/scan-out/confirm`, { trip_id: preview.trip_id, lat: preview.drop_lat, lng: preview.drop_lng, pin }, { headers });
      setPreview(null);
      if (res.data.wallet_balance !== null && onBalanceUpdated) onBalanceUpdated(Number(res.data.wallet_balance));
      Alert.alert(
        res.data.breakdown?.is_free_grace ? (bn ? 'ফ্রি এক্সিট সম্পন্ন' : 'Free Exit Completed') : (bn ? 'ভাড়া পরিশোধ সফল!' : 'Fare Paid Successfully!'),
        res.data.breakdown?.is_free_grace
          ? (bn ? `আপনি ${res.data.breakdown.distance_m} মিটারের মধ্যেই নেমে গেছেন—কোনো বিল কাটা হয়নি।` : `Exited within ${res.data.breakdown.distance_m}m — ৳0 charged.`)
          : (bn ? `দূরত্ব: ${res.data.breakdown?.distance_km} km\nমোট ভাড়া: ৳${res.data.breakdown?.fare_amount} ওয়ালেট থেকে পরিশোধ হয়েছে।` : `Distance: ${res.data.breakdown?.distance_km} km\nFare: ৳${res.data.breakdown?.fare_amount} paid from wallet.`)
      );
      loadLive();
    } catch (e) {
      setPinErr(e.response?.data?.error || (bn ? 'কনফার্ম করা যায়নি' : 'Confirmation failed'));
      if (e.response?.data?.customer_care_phone) setCarePhone(e.response.data.customer_care_phone);
    } finally { setLoading(false); }
  };

  const buildMapHtml = () => {
    const centerLat = gps?.lat || 23.8103, centerLng = gps?.lng || 90.4125;
    const busesJson = JSON.stringify((data?.buses || []).filter(b => b.has_live_gps && b.lat && b.lng));
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/>
    <link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet"/>
    <script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
    <style>html,body,#m{margin:0;padding:0;width:100%;height:100%;background:#0f172a;}.maplibregl-ctrl-attrib,.maplibregl-ctrl-logo{display:none!important;}</style></head><body><div id="m"></div>
    <script>
      const map=new maplibregl.Map({container:'m',style:'https://tiles.openfreemap.org/styles/liberty',center:[${centerLng},${centerLat}],zoom:14,pitch:45,bearing:-10,attributionControl:false});
      const me=document.createElement('div');me.innerHTML='<div style="width:16px;height:16px;border-radius:50%;background:#00D2B8;border:3px solid #fff;box-shadow:0 0 10px #00D2B8"></div>';
      new maplibregl.Marker({element:me}).setLngLat([${centerLng},${centerLat}]).addTo(map);
      ${busesJson}.forEach(b=>{
        const el=document.createElement('div');
        const logo=b.logo_url?'<img src="'+b.logo_url+'" style="width:22px;height:22px;border-radius:6px;object-fit:cover"/>':'🚌';
        el.innerHTML='<div style="display:flex;flex-direction:column;align-items:center"><div style="background:#0F172A;color:#A3E635;padding:2px 6px;border-radius:8px;font-weight:800;font-size:10px;border:1.5px solid #00D2B8;white-space:nowrap">'+b.transport_name+'</div><div style="margin-top:2px;background:#10B981;color:#022c22;padding:3px 6px;border-radius:10px;border:2px solid #fff;font-weight:900;font-size:11px;display:flex;align-items:center;gap:4px">'+logo+'</div></div>';
        new maplibregl.Marker({element:el}).setLngLat([b.lng,b.lat]).setPopup(new maplibregl.Popup({offset:18}).setHTML('<b>'+b.transport_name+'</b><br/>'+b.plate_number+'<br/>'+b.route_name)).addTo(map);
      });
    </script></body></html>`;
  };
  const activeTrip = data?.active_trip;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
        {/* Header */}
        <View style={st.header}>
          <TouchableOpacity onPress={onClose} style={st.iconBtn}><Ionicons name="arrow-back" size={22} color="#fff" /></TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.hTitle}>{bn ? 'লোকাল বাস ট্রানজিট' : 'Local Bus Transit'}</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: gps ? '#10B981' : '#F59E0B' }} />
              <Text style={{ color: '#CBD5E1', fontSize: 11, fontWeight: '700' }}>
                {gps ? `GPS Ready (±${gps.acc}m)` : gpsBusy ? (bn ? 'GPS লোকেশন খুঁজছে...' : 'Locking GPS...') : 'GPS Wait'}
              </Text>
            </View>
          </View>
          <TouchableOpacity onPress={() => { startFastGps(); loadLive(); }} style={st.iconBtn}>
            <Ionicons name="refresh" size={20} color="#00D2B8" />
          </TouchableOpacity>
        </View>

        {loading && !data ? (
          <View style={st.center}><ActivityIndicator size="large" color="#00D2B8" /></View>
        ) : !data?.eligible && !activeTrip ? (
          <View style={st.lockWrap}>
            <View style={st.lockCard}>
              <View style={st.lockIcon}><MaterialCommunityIcons name="bus-alert" size={38} color="#F59E0B" /></View>
              <Text style={st.lockTitle}>{bn ? 'ন্যূনতম ওয়ালেট ব্যালেন্স প্রয়োজন' : 'Minimum Wallet Balance Required'}</Text>
              <Text style={st.lockSub}>
                {bn ? 'লোকাল বাস সার্ভিস চালু করতে আপনার Zoddir Wallet-এ কমপক্ষে ' : 'You need at least '}
                <Text style={{ fontWeight: '900', color: '#0F172A' }}>৳{data?.min_wallet ?? 50}</Text>
                {bn ? ' ব্যালেন্স থাকতে হবে।\nবর্তমান ব্যালেন্স: ' : ' in your Zoddir Wallet to use Local Bus.\nCurrent Balance: '}
                <Text style={{ fontWeight: '900', color: '#E11D48' }}>৳{Number(data?.balance || 0).toFixed(0)}</Text>
              </Text>
              <TouchableOpacity onPress={() => { onClose(); onOpenWallet(true); }} style={st.primaryBtn}>
                <Ionicons name="wallet" size={18} color="#0F172A" />
                <Text style={st.primaryBtnTxt}>{bn ? 'এখনই Wallet রিচার্জ করুন' : 'Recharge Wallet Now'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 36 }}>
            {activeTrip ? (
              <View style={st.activeCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 12 }}>● ACTIVE BUS TRIP</Text>
                  <Text style={{ color: '#CBD5E1', fontSize: 11 }}>{bn ? 'পিকআপ GPS লকড ✓' : 'Pickup GPS Locked ✓'}</Text>
                </View>
                <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900', marginTop: 6 }}>{activeTrip.transport_name}</Text>
                <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 13 }}>{activeTrip.plate_number} · {activeTrip.route_name}</Text>
                <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 6 }}>
                  {bn ? `নামার সময় একই বাসের QR স্ক্যান করে ভাড়া পরিশোধ করুন (না নামলে সর্বোচ্চ ৳${activeTrip.max_route_fare} অটো-কাটা হবে)।` : `Scan the same bus QR when getting off (auto-charges max ৳${activeTrip.max_route_fare} if forgotten).`}
                </Text>
                <TouchableOpacity onPress={openScanner} style={[st.primaryBtn, { marginTop: 14, backgroundColor: '#F59E0B' }]}>
                  <Ionicons name="qr-code" size={20} color="#0F172A" />
                  <Text style={st.primaryBtnTxt}>{bn ? 'নামার সময় QR স্ক্যান করুন (Scan-Out)' : 'Scan QR to Exit (Scan-Out)'}</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    setPin(''); setPinErr('');
                    setPreview({ trip_id: activeTrip.id, transport_name: activeTrip.transport_name, plate_number: activeTrip.plate_number, route_name: activeTrip.route_name, distance_m: 0, distance_km: 0, fare_amount: Number(activeTrip.max_route_fare || 60), is_free_grace: false, is_forgot_close: true });
                  }}
                  style={{ marginTop: 10, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: '#475569', alignItems: 'center' }}
                >
                  <Text style={{ color: '#CBD5E1', fontSize: 12, fontWeight: '800' }}>
                    {bn ? `নামার সময় স্ক্যান করতে ভুলে গেছেন? Max ভাড়ায় (৳${activeTrip.max_route_fare}) ক্লোজ করুন` : `Forgot to Scan Out? Close Trip (Max ৳${activeTrip.max_route_fare})`}
                  </Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={st.scanCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <View>
                    <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700' }}>{bn ? 'ওয়ালেট ব্যালেন্স' : 'Wallet Balance'}</Text>
                    <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900' }}>৳{Number(data?.balance || 0).toFixed(0)}</Text>
                  </View>
                  <TouchableOpacity onPress={() => { onClose(); onOpenWallet(true); }} style={st.topUpPill}>
                    <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 11 }}>{bn ? '+ রিচার্জ' : '+ Top Up'}</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={openScanner} style={st.primaryBtn}>
                  <Ionicons name="qr-code-outline" size={22} color="#0F172A" />
                  <Text style={st.primaryBtnTxt}>{bn ? 'বাস QR স্ক্যান করুন (যাত্রা শুরু)' : 'Scan Bus QR (Board Bus)'}</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* 3D Live Bus Map */}
            <View style={st.mapCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 14 }}>{bn ? 'লাইভ 3D বাস ম্যাপ' : 'Live 3D Bus Map'}</Text>
                <Text style={{ fontSize: 11, color: '#059669', fontWeight: '800' }}>{(data?.buses || []).filter(b => b.has_live_gps).length} {bn ? 'টি লাইভ' : 'Live'}</Text>
              </View>
              <View style={{ height: 220, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0' }}>
                <WebView originWhitelist={['*']} source={{ html: buildMapHtml() }} style={{ flex: 1 }} />
              </View>
            </View>

            {/* Clean Clickable Buses List */}
            <Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 15, marginTop: 14, marginBottom: 8 }}>{bn ? 'সক্রিয় বাসসমূহ (ভাড়া দেখতে ক্লিক করুন)' : 'Registered Buses (Tap for Fare Info)'}</Text>
            {(data?.buses || []).map(b => {
              const open = expandedBusId === b.id;
              return (
                <TouchableOpacity key={b.id} activeOpacity={0.85} onPress={() => setExpandedBusId(open ? null : b.id)} style={st.busRowWrap}>
                  <View style={st.busRow}>
                    {b.logo_url ? (
                      <Image source={{ uri: b.logo_url }} style={st.busLogoImg} />
                    ) : (
                      <View style={st.busIcon}><MaterialCommunityIcons name="bus" size={22} color="#00D2B8" /></View>
                    )}
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 14 }}>{b.transport_name} <Text style={{ color: '#0284C7', fontSize: 12 }}>({b.plate_number})</Text></Text>
                      <Text style={{ fontSize: 12, color: '#475569' }}>{b.route_name}</Text>
                    </View>
                    <View style={[st.gpsBadge, { backgroundColor: b.has_live_gps ? '#DCFCE7' : '#F1F5F9' }]}>
                      <Text style={{ fontSize: 10, fontWeight: '800', color: b.has_live_gps ? '#166534' : '#64748B' }}>{b.has_live_gps ? 'LIVE' : 'QR'}</Text>
                    </View>
                    <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color="#94A3B8" />
                  </View>
                  {open && (
                    <View style={st.fareDrawer}>
                      <Text style={st.fareInfoTxt}>{bn ? `• বেস ভাড়া: ৳${b.base_fare} (প্রথম ${b.min_km} কিমি)` : `• Base Fare: ৳${b.base_fare} (First ${b.min_km} km)`}</Text>
                      <Text style={st.fareInfoTxt}>{bn ? `• পরবর্তী প্রতি কিমি: ৳${b.per_km_rate} | সর্বোচ্চ ভাড়া: ৳${b.max_route_fare}` : `• Per KM: ৳${b.per_km_rate} | Max Route Fare: ৳${b.max_route_fare}`}</Text>
                      <Text style={st.fareInfoTxt}>{bn ? `• ${b.grace_distance_m} মিটারের মধ্যে নেমে গেলে ফ্রি এক্সিট (৳০)` : `• Free exit within ${b.grace_distance_m}m (৳0)`}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
            {!data?.buses?.length && <Text style={{ color: '#94A3B8', textAlign: 'center', marginTop: 12 }}>{bn ? 'বর্তমানে কোনো সক্রিয় বাস নেই' : 'No active buses available'}</Text>}
          </ScrollView>
        )}

        {/* QR Camera Scanner Modal */}
        <Modal visible={scannerOpen} animationType="fade" onRequestClose={() => setScannerOpen(false)}>
          <View style={{ flex: 1, backgroundColor: '#000' }}>
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={handleQrScanned} />
            <View style={st.scanOverlay}>
              {/* Premium Trip Header Badge */}
              <View style={st.scanHeaderBadge}>
                <View style={st.pulseDot} />
                <Text style={st.scanHeaderTxt}>
                  {activeTrip
                    ? (bn ? 'ZODDIR TRIP CLOSED' : 'ZODDIR TRIP CLOSED')
                    : (bn ? 'ZODDIR TRIP START' : 'ZODDIR TRIP START')}
                </Text>
              </View>

              {/* Viewfinder Frame with 4 Corners & Moving Laser */}
              <View style={st.scanFrame}>
                {/* 4 Corners */}
                <View style={[st.corner, st.tl]} />
                <View style={[st.corner, st.tr]} />
                <View style={[st.corner, st.bl]} />
                <View style={[st.corner, st.br]} />

                {/* Animated Glowing Laser Beam */}
                <Animated.View style={[st.laserLine, { transform: [{ translateY: laserAnim }] }]}>
                  <View style={st.laserGlow} />
                </Animated.View>
              </View>

              <Text style={{ color: '#E2E8F0', fontSize: 13, fontWeight: '700', marginTop: 22, textAlign: 'center' }}>
                {bn ? 'বাসের QR কোডটি ফ্রেমের মাঝে ধরুন' : 'Align Bus QR code inside the frame'}
              </Text>

              <TouchableOpacity onPress={() => setScannerOpen(false)} style={st.cancelScanBtn}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 14 }}>{bn ? 'বাতিল' : 'Cancel'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </Modal>

        {/* Fare Popup & PIN Confirmation Modal */}
        <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(null)}>
          <View style={st.popBg}>
            <View style={st.popCard}>
              <Text style={{ fontSize: 11, fontWeight: '900', color: '#059669', letterSpacing: 1 }}>LOCAL BUS FARE SUMMARY</Text>
              <Text style={{ fontSize: 19, fontWeight: '900', color: '#0F172A', marginTop: 4 }}>{preview?.transport_name}</Text>
              <Text style={{ fontSize: 12, color: '#64748B', fontWeight: '700' }}>{preview?.plate_number} · {preview?.route_name}</Text>

              <View style={st.fareBox}>
                <Text style={{ fontSize: 12, color: '#475569' }}>
                  {bn ? 'অতিক্রান্ত দূরত্ব: ' : 'Distance Traveled: '}
                  <Text style={{ fontWeight: '900', color: '#0F172A' }}>{preview?.is_free_grace ? `${preview?.distance_m} m` : `${preview?.distance_km} km`}</Text>
                </Text>
                <Text style={{ fontSize: 32, fontWeight: '900', color: preview?.is_free_grace ? '#059669' : '#0F172A', marginTop: 6 }}>
                  {preview?.is_free_grace ? (bn ? '৳0 (ফ্রি)' : '৳0 (Free)') : `৳${preview?.fare_amount}`}
                </Text>
                {preview?.is_free_grace && <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700', marginTop: 2 }}>{bn ? 'স্বল্প দূরত্বের ভেতরে নেমে যাওয়ায় কোনো ভাড়া প্রযোজ্য নয়' : 'Exited within grace distance — no charge'}</Text>}
              </View>

              {!preview?.is_free_grace && Number(preview?.fare_amount || 0) > 0 && (
                <>
                  <TextInput value={pin} onChangeText={setPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder={bn ? '৪ ডিজিটের Wallet PIN দিন' : 'Enter 4-digit Wallet PIN'} style={st.pinInput} />
                  {!!pinErr && (
                    <View style={{ marginBottom: 8, alignItems: 'center' }}>
                      <Text style={{ color: '#E11D48', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{pinErr}</Text>
                      <TouchableOpacity onPress={() => Linking.openURL(`tel:${carePhone.replace(/\s+/g, '')}`)} style={{ marginTop: 4 }}>
                        <Text style={{ color: '#0284C7', fontSize: 12, fontWeight: '800' }}>📞 {bn ? 'কাস্টমার কেয়ার' : 'Customer Care'}: {carePhone}</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </>
              )}

              <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                <TouchableOpacity onPress={() => setPreview(null)} style={st.cancelPopBtn}><Text style={{ fontWeight: '800', color: '#475569' }}>{bn ? 'বাতিল' : 'Cancel'}</Text></TouchableOpacity>
                <TouchableOpacity onPress={confirmScanOut} style={[st.primaryBtn, { flex: 1 }]} disabled={loading}>
                  <Text style={st.primaryBtnTxt}>{loading ? (bn ? 'অপেক্ষা...' : 'Processing...') : (bn ? 'কনফার্ম করুন' : 'Confirm Pay')}</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  scanHeaderBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    backgroundColor: '#0F172A', paddingHorizontal: 16, paddingVertical: 8,
    borderRadius: 20, borderWidth: 1.5, borderColor: '#00D2B8',
    marginBottom: 24, shadowColor: '#00D2B8', shadowOpacity: 0.5, shadowRadius: 10, elevation: 6
  },
  pulseDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#00D2B8' },
  scanHeaderTxt: { color: '#00D2B8', fontWeight: '900', fontSize: 13, letterSpacing: 1 },
  scanFrame: { width: 230, height: 230, position: 'relative', overflow: 'hidden' },
  corner: { position: 'absolute', width: 26, height: 26, borderColor: '#00D2B8' },
  tl: { top: 0, left: 0, borderTopWidth: 3.5, borderLeftWidth: 3.5, borderTopLeftRadius: 10 },
  tr: { top: 0, right: 0, borderTopWidth: 3.5, borderRightWidth: 3.5, borderTopRightRadius: 10 },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3.5, borderLeftWidth: 3.5, borderBottomLeftRadius: 10 },
  br: { bottom: 0, right: 0, borderBottomWidth: 3.5, borderRightWidth: 3.5, borderBottomRightRadius: 10 },
  laserLine: { width: '100%', height: 2.5, backgroundColor: '#00D2B8' },
  laserGlow: { position: 'absolute', top: -8, left: 0, right: 0, height: 18, backgroundColor: 'rgba(0, 210, 184, 0.35)' },
  cancelScanBtn: { marginTop: 28, backgroundColor: '#E11D48', paddingHorizontal: 32, paddingVertical: 12, borderRadius: 14 },
  header: { backgroundColor: '#0F172A', paddingTop: 46, paddingBottom: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  iconBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  hTitle: { color: '#fff', fontSize: 18, fontWeight: '900' },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  lockWrap: { flex: 1, justifyContent: 'center', padding: 20 },
  lockCard: { backgroundColor: '#fff', borderRadius: 24, padding: 22, alignItems: 'center', borderWidth: 1, borderColor: '#FDE68A' },
  lockIcon: { width: 70, height: 70, borderRadius: 35, backgroundColor: '#FEF3C7', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  lockTitle: { fontSize: 18, fontWeight: '900', color: '#0F172A', textAlign: 'center' },
  lockSub: { fontSize: 13, color: '#475569', textAlign: 'center', marginVertical: 10, lineHeight: 20 },
  activeCard: { backgroundColor: '#0F172A', borderRadius: 22, padding: 18, borderWidth: 1.5, borderColor: '#10B981', marginBottom: 12 },
  scanCard: { backgroundColor: '#0F172A', borderRadius: 22, padding: 18, marginBottom: 12 },
  topUpPill: { backgroundColor: '#1E293B', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, borderWidth: 1, borderColor: '#00D2B855' },
  primaryBtn: { backgroundColor: '#00D2B8', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, width: '100%' },
  primaryBtnTxt: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  mapCard: { backgroundColor: '#fff', borderRadius: 20, padding: 12, borderWidth: 1, borderColor: '#E2E8F0' },
  busRowWrap: { backgroundColor: '#fff', borderRadius: 16, marginBottom: 8, borderWidth: 1, borderColor: '#E2E8F0', overflow: 'hidden' },
  busRow: { padding: 12, flexDirection: 'row', alignItems: 'center', gap: 10 },
  busIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  busLogoImg: { width: 42, height: 42, borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1' },
  fareDrawer: { backgroundColor: '#F8FAFC', paddingHorizontal: 14, paddingVertical: 10, borderTopWidth: 1, borderTopColor: '#E2E8F0', gap: 3 },
  fareInfoTxt: { fontSize: 12, color: '#334155', fontWeight: '700' },
  gpsBadge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 },
  scanOverlay: { position: 'absolute', inset: 0, backgroundColor: 'rgba(0,0,0,0.45)', alignItems: 'center', justifyContent: 'center', padding: 20 },
  scanFrame: { width: 230, height: 230, borderRadius: 24, borderWidth: 3, borderColor: '#00D2B8', backgroundColor: 'transparent' },
  cancelScanBtn: { marginTop: 26, backgroundColor: '#E11D48', paddingHorizontal: 26, paddingVertical: 12, borderRadius: 14 },
  popBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.75)', justifyContent: 'center', padding: 20 },
  popCard: { backgroundColor: '#fff', borderRadius: 24, padding: 20, alignItems: 'center' },
  fareBox: { width: '100%', backgroundColor: '#F1F5F9', borderRadius: 16, padding: 14, alignItems: 'center', marginVertical: 14 },
  pinInput: { width: '100%', backgroundColor: '#F8FAFC', borderRadius: 14, padding: 13, fontSize: 18, fontWeight: '900', textAlign: 'center', letterSpacing: 6, borderWidth: 1, borderColor: '#CBD5E1', marginBottom: 10 },
  cancelPopBtn: { backgroundColor: '#E2E8F0', borderRadius: 14, paddingHorizontal: 18, justifyContent: 'center' }
});