import React, { useState, useEffect, useRef } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, ActivityIndicator, Alert, TextInput, Linking, StyleSheet } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Location from 'expo-location';
import { WebView } from 'react-native-webview';
import axios from 'axios';

export default function LocalBusModal({ visible, onClose, token, API, onOpenWallet, onBalanceUpdated }) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [gps, setGps] = useState(null);
  const [gpsBusy, setGpsBusy] = useState(false);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [preview, setPreview] = useState(null);
  const [pin, setPin] = useState('');
  const [pinErr, setPinErr] = useState('');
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
        { accuracy: Location.Accuracy.High, timeInterval: 2500, distanceInterval: 5 },
        (pos) => { if (pos?.coords) setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 15) }); }
      );
    } catch {} finally { setGpsBusy(false); }
  };

  const ensureExactGps = async () => {
    if (gps?.lat && gps?.lng && (gps.acc || 99) <= 60) return gps;
    const { status } = await Location.requestForegroundPermissionsAsync();
    if (status !== 'granted') throw new Error('লোকেশন পারমিশন দিন!');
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
      Alert.alert('Error', e.response?.data?.error || 'লোকাল বাস তথ্য লোড করা যায়নি');
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (visible) {
      setPreview(null); setPin(''); setPinErr('');
      startFastGps();
      loadLive();
    } else if (watchSub.current) {
      watchSub.current.remove();
      watchSub.current = null;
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
      return Alert.alert('GPS প্রয়োজন', e.message || 'পিকআপ লোকেশন ক্যাচ করার জন্য GPS চালু করুন।');
    }
    if (!permission?.granted) {
      const p = await requestPermission();
      if (!p.granted) return Alert.alert('Camera Permission', 'বাস QR স্ক্যান করতে ক্যামেরার অনুমতি দিন।');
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
        Alert.alert('ট্রিপ শুরু হয়েছে!', `${res.data.trip.transport_name} (${res.data.trip.plate_number})\nপিকআপ লোকেশন লক হয়েছে। নামার সময় আবার QR স্ক্যান করুন।`);
        loadLive();
      } else {
        const res = await axios.post(`${API}/api/bus/scan-out/preview`, { qr_data: qrRaw, lat: loc.lat, lng: loc.lng }, { headers });
        setPin(''); setPinErr('');
        setPreview({ ...res.data, drop_lat: loc.lat, drop_lng: loc.lng });
      }
    } catch (e) {
      Alert.alert('স্ক্যান ব্যর্থ', e.response?.data?.error || 'QR কোড যাচাই করা যায়নি');
    } finally { setLoading(false); }
  };

  const confirmScanOut = async () => {
    if (!preview) return;
    if (!preview.is_free_grace && preview.fare_amount > 0 && !/^\d{4}$/.test(pin)) {
      return setPinErr('ভাড়া পরিশোধ করতে ৪ ডিজিটের Wallet PIN দিন');
    }
    setLoading(true); setPinErr('');
    try {
      const res = await axios.post(`${API}/api/bus/scan-out/confirm`, {
        trip_id: preview.trip_id,
        lat: preview.drop_lat,
        lng: preview.drop_lng,
        pin
      }, { headers });
      setPreview(null);
      if (res.data.wallet_balance !== null && onBalanceUpdated) onBalanceUpdated(Number(res.data.wallet_balance));
      Alert.alert(
        res.data.breakdown?.is_free_grace ? 'ফ্রি এক্সিট সম্পন্ন' : 'ভাড়া পরিশোধ সফল!',
        res.data.breakdown?.is_free_grace
          ? `আপনি ${res.data.breakdown.distance_m} মিটারের মধ্যেই নেমে গেছেন—কোনো বিল কাটা হয়নি।`
          : `দূরত্ব: ${res.data.breakdown?.distance_km} km\nমোট ভাড়া: ৳${res.data.breakdown?.fare_amount} ওয়ালেট থেকে পরিশোধ হয়েছে।`
      );
      loadLive();
    } catch (e) {
      const msg = e.response?.data?.error || 'কনফার্ম করা যায়নি';
      setPinErr(msg);
      if (e.response?.data?.customer_care_phone) setCarePhone(e.response.data.customer_care_phone);
    } finally { setLoading(false); }
  };

  const buildMapHtml = () => {
    const centerLat = gps?.lat || 23.8103, centerLng = gps?.lng || 90.4125;
    const busesJson = JSON.stringify((data?.buses || []).filter(b => b.has_live_gps && b.lat && b.lng));
    return `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"/>
    <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"/>
    <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
    <style>html,body,#m{margin:0;padding:0;width:100%;height:100%;background:#0f172a;}</style></head><body><div id="m"></div>
    <script>
      const map=L.map('m',{zoomControl:false}).setView([${centerLat},${centerLng}],13);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png').addTo(map);
      L.circleMarker([${centerLat},${centerLng}],{radius:8,color:'#fff',weight:2,fillColor:'#00D2B8',fillOpacity:1}).addTo(map).bindPopup('আপনি');
      ${busesJson}.forEach(b=>{
        const ic=L.divIcon({className:'',html:'<div style="background:#0F172A;color:#A3E635;padding:3px 7px;border-radius:10px;font-weight:800;font-size:10px;border:2px solid #00D2B8;white-space:nowrap;box-shadow:0 3px 10px rgba(0,0,0,.4)">🚌 '+b.transport_name+'</div>'});
        L.marker([b.lat,b.lng],{icon:ic}).addTo(map).bindPopup('<b>'+b.transport_name+'</b><br/>'+b.plate_number+'<br/>'+b.route_name);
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
            <Text style={st.hTitle}>Local Bus Transit</Text>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: gps ? '#10B981' : '#F59E0B' }} />
              <Text style={{ color: '#CBD5E1', fontSize: 11, fontWeight: '700' }}>
                {gps ? `GPS Ready (±${gps.acc}m)` : gpsBusy ? 'GPS লোকেশন খুঁজছে...' : 'GPS Wait'}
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
              <Text style={st.lockTitle}>ন্যূনতম ওয়ালেট ব্যালেন্স প্রয়োজন</Text>
              <Text style={st.lockSub}>
                লোকাল বাস সার্ভিস চালু করতে আপনার Zoddir Wallet-এ কমপক্ষে <Text style={{ fontWeight: '900', color: '#0F172A' }}>৳{data?.min_wallet ?? 50}</Text> ব্যালেন্স থাকতে হবে।{'\n'}
                বর্তমান ব্যালেন্স: <Text style={{ fontWeight: '900', color: '#E11D48' }}>৳{Number(data?.balance || 0).toFixed(0)}</Text>
              </Text>
              <TouchableOpacity onPress={() => { onClose(); onOpenWallet(true); }} style={st.primaryBtn}>
                <Ionicons name="wallet" size={18} color="#0F172A" />
                <Text style={st.primaryBtnTxt}>এখনই Wallet রিচার্জ করুন</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 14, paddingBottom: 36 }}>
            {/* Wallet & Active Trip Status */}
            {activeTrip ? (
              <View style={st.activeCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 12 }}>● ACTIVE BUS TRIP</Text>
                  <Text style={{ color: '#CBD5E1', fontSize: 11 }}>Pickup GPS Locked ✓</Text>
                </View>
                <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900', marginTop: 6 }}>{activeTrip.transport_name}</Text>
                <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 13 }}>{activeTrip.plate_number} · {activeTrip.route_name}</Text>
                <Text style={{ color: '#94A3B8', fontSize: 11, marginTop: 6 }}>নামার সময় একই বাসের QR স্ক্যান করে ভাড়া পরিশোধ করুন (২ ঘণ্টার মধ্যে স্ক্যান না করলে সর্বোচ্চ ভাড়া ৳{activeTrip.max_route_fare} অটো-কাটা হবে)।</Text>
                <TouchableOpacity onPress={openScanner} style={[st.primaryBtn, { marginTop: 14, backgroundColor: '#F59E0B' }]}>
                  <Ionicons name="qr-code" size={20} color="#0F172A" />
                  <Text style={st.primaryBtnTxt}>নামার সময় QR স্ক্যান করুন (Scan-Out)</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <View style={st.scanCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
                  <View>
                    <Text style={{ color: '#94A3B8', fontSize: 11, fontWeight: '700' }}>ওয়ালেট ব্যালেন্স</Text>
                    <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900' }}>৳{Number(data?.balance || 0).toFixed(0)}</Text>
                  </View>
                  <TouchableOpacity onPress={() => { onClose(); onOpenWallet(true); }} style={st.topUpPill}>
                    <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 11 }}>+ রিচার্জ</Text>
                  </TouchableOpacity>
                </View>
                <TouchableOpacity onPress={openScanner} style={st.primaryBtn}>
                  <Ionicons name="qr-code-outline" size={22} color="#0F172A" />
                  <Text style={st.primaryBtnTxt}>বাস QR স্ক্যান করুন (যাত্রা শুরু)</Text>
                </TouchableOpacity>
              </View>
            )}

            {/* Live Bus Map */}
            <View style={st.mapCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                <Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 14 }}>লাইভ রেজিস্টার্ড বাস ম্যাপ</Text>
                <Text style={{ fontSize: 11, color: '#059669', fontWeight: '800' }}>{(data?.buses || []).filter(b => b.has_live_gps).length} টি লাইভ</Text>
              </View>
              <View style={{ height: 210, borderRadius: 16, overflow: 'hidden', borderWidth: 1, borderColor: '#E2E8F0' }}>
                <WebView originWhitelist={['*']} source={{ html: buildMapHtml() }} style={{ flex: 1 }} />
              </View>
            </View>

            {/* Registered Buses & Routes */}
            <Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 15, marginTop: 14, marginBottom: 8 }}>সক্রিয় লোকাল বাস ও রুটসমূহ</Text>
            {(data?.buses || []).map(b => (
              <View key={b.id} style={st.busRow}>
                <View style={st.busIcon}><MaterialCommunityIcons name="bus" size={22} color="#00D2B8" /></View>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontWeight: '900', color: '#0F172A', fontSize: 14 }}>{b.transport_name} <Text style={{ color: '#0284C7', fontSize: 12 }}>({b.plate_number})</Text></Text>
                  <Text style={{ fontSize: 12, color: '#475569' }}>{b.route_name}</Text>
                  <Text style={{ fontSize: 11, color: '#64748B', marginTop: 2 }}>Base ৳{b.base_fare} ({b.min_km}km) · +৳{b.per_km_rate}/km · Max ৳{b.max_route_fare} · {b.grace_distance_m}m ফ্রি</Text>
                </View>
                <View style={[st.gpsBadge, { backgroundColor: b.has_live_gps ? '#DCFCE7' : '#F1F5F9' }]}>
                  <Text style={{ fontSize: 10, fontWeight: '800', color: b.has_live_gps ? '#166534' : '#64748B' }}>{b.has_live_gps ? 'LIVE' : 'QR'}</Text>
                </View>
              </View>
            ))}
            {!data?.buses?.length && <Text style={{ color: '#94A3B8', textAlign: 'center', marginTop: 12 }}>বর্তমানে কোনো সক্রিয় বাস নেই</Text>}
          </ScrollView>
        )}

        {/* QR Camera Scanner Modal */}
        <Modal visible={scannerOpen} animationType="fade" onRequestClose={() => setScannerOpen(false)}>
          <View style={{ flex: 1, backgroundColor: '#000' }}>
            <CameraView style={{ flex: 1 }} facing="back" barcodeScannerSettings={{ barcodeTypes: ['qr'] }} onBarcodeScanned={handleQrScanned} />
            <View style={st.scanOverlay}>
              <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 14, marginBottom: 6 }}>
                {gps ? `✓ GPS লকড (${gps.lat.toFixed(4)}, ${gps.lng.toFixed(4)})` : 'GPS লক হচ্ছে...'}
              </Text>
              <View style={st.scanFrame} />
              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700', marginTop: 16 }}>বাসের ভেতরের QR কোডটি বক্সের মাঝে ধরুন</Text>
              <TouchableOpacity onPress={() => setScannerOpen(false)} style={st.cancelScanBtn}>
                <Text style={{ color: '#fff', fontWeight: '800' }}>বাতিল করুন</Text>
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
                <Text style={{ fontSize: 12, color: '#475569' }}>অতিক্রান্ত দূরত্ব: <b style={{ color: '#0F172A' }}>{preview?.is_free_grace ? `${preview?.distance_m} মিটার` : `${preview?.distance_km} কিমি`}</b></Text>
                <Text style={{ fontSize: 32, fontWeight: '900', color: preview?.is_free_grace ? '#059669' : '#0F172A', marginTop: 6 }}>
                  {preview?.is_free_grace ? '৳0 (ফ্রি)' : `৳${preview?.fare_amount}`}
                </Text>
                {preview?.is_free_grace && <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700', marginTop: 2 }}>স্বল্প দূরত্বের ভেতরে নেমে যাওয়ায় কোনো ভাড়া প্রযোজ্য নয়</Text>}
              </View>

              {!preview?.is_free_grace && Number(preview?.fare_amount || 0) > 0 && (
                <>
                  <TextInput value={pin} onChangeText={setPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="৪ ডিজিটের Wallet PIN দিন" style={st.pinInput} />
                  {!!pinErr && (
                    <View style={{ marginBottom: 8, alignItems: 'center' }}>
                      <Text style={{ color: '#E11D48', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>{pinErr}</Text>
                      <TouchableOpacity onPress={() => Linking.openURL(`tel:${carePhone.replace(/\s+/g, '')}`)} style={{ marginTop: 4 }}>
                        <Text style={{ color: '#0284C7', fontSize: 12, fontWeight: '800' }}>📞 কাস্টমার কেয়ার: {carePhone}</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </>
              )}

              <View style={{ flexDirection: 'row', gap: 10, width: '100%' }}>
                <TouchableOpacity onPress={() => setPreview(null)} style={st.cancelPopBtn}><Text style={{ fontWeight: '800', color: '#475569' }}>বাতিল</Text></TouchableOpacity>
                <TouchableOpacity onPress={confirmScanOut} style={[st.primaryBtn, { flex: 1 }]} disabled={loading}>
                  <Text style={st.primaryBtnTxt}>{loading ? 'অপেক্ষা...' : 'কনফার্ম করুন'}</Text>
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
  busRow: { backgroundColor: '#fff', borderRadius: 16, padding: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: '#E2E8F0' },
  busIcon: { width: 42, height: 42, borderRadius: 12, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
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