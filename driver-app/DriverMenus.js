import React, { useState, useEffect } from 'react';
import {
  StyleSheet, Text, View, Modal, TouchableOpacity, TextInput,
  ScrollView, Image, Alert, ActivityIndicator, Share, Linking, Switch
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import axios from 'axios';
import { PaymentLogo } from './BrandIcons';
import { STRINGS } from './i18n';

const BRANDS = ['Toyota', 'Honda', 'Suzuki', 'Yamaha', 'Bajaj', 'TVS', 'Hero', 'Hyundai', 'Tata', 'Eicher', 'Ashok Leyland'];
const YEARS = ['2026', '2025', '2024', '2023', '2022', '2020', '2018', '2015', '2010', '2005'];

const DEFAULT_DOCS_BY_TYPE = {
  BIKE: ['Vehicle Registration', 'National ID (NID)', 'Driving License', 'Tax Token'],
  CNG: ['Vehicle Registration', 'National ID (NID)', 'Driving License', 'Route Permit'],
  CAR: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'National ID (NID)', 'Enlistment Certificate'],
  XL: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'National ID (NID)', 'Enlistment Certificate'],
  AMBULANCE: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'National ID (NID)', 'Ambulance Permit'],
  TRUCK: ['Vehicle Registration', 'Fitness Certificate', 'Tax Token', 'Driving License', 'Route Permit']
};

function getDocCategoryKey(vt) {
  const s = String(vt || 'BIKE').toUpperCase();
  if (s.startsWith('AMB_')) return 'AMBULANCE';
  if (s.startsWith('TRK_')) return 'TRUCK';
  return s;
}

function getVehIconName(vt) {
  const s = String(vt || '').toUpperCase();
  if (s === 'BIKE') return 'motorbike';
  if (s === 'CNG') return 'rickshaw';
  if (s.startsWith('AMB_')) return 'ambulance';
  if (s.startsWith('TRK_')) return 'truck-fast';
  return 'car-side';
}

export default function DriverMenus({
  screen, setScreen, onClose, user, token, API, onRefreshUser, onLogout,
  wallet, txns, withdraws, duePayments = [], onReloadWallet, lang, setLang, nightMode, setNightMode,
  recordOnTrip, setRecordOnTrip, onOpenSafety, onOpenSupport
}) {
  const insets = useSafeAreaInsets();
  const t = STRINGS[lang || 'en'];
  const bn = lang === 'bn';
  const dp = user?.driverProfile || {};
  const [loading, setLoading] = useState(false);
  const [pubSettings, setPubSettings] = useState({});
  const initDocKey = getDocCategoryKey(dp.vehicle_type);
  const [reqDocs, setReqDocs] = useState(DEFAULT_DOCS_BY_TYPE[initDocKey] || DEFAULT_DOCS_BY_TYPE.BIKE);

  const [vType, setVType] = useState(dp.vehicle_type || 'BIKE');
  const [vMake, setVMake] = useState('Toyota');
  const [vModel, setVModel] = useState(dp.vehicle_model || '');
  const [vYear, setVYear] = useState('2022');
  const [vPlate, setVPlate] = useState(dp.plate_number || '');
  const [vLicense, setVLicense] = useState(dp.license_number || '');

  const [docTarget, setDocTarget] = useState('');
  const [docsMap, setDocsMap] = useState(dp.docs_json || {});
  const [qrPhoto, setQrPhoto] = useState(dp.qr_photo || null);

  const [pName, setPName] = useState(user?.name || '');
  const [pPhone, setPPhone] = useState(user?.phone || '');
  const [pEmail, setPEmail] = useState(user?.email || '');
  const [pBkash, setPBkash] = useState(user?.bkash_number || '');
  const [pNagad, setPNagad] = useState(user?.nagad_number || '');
  const [pAvatar, setPAvatar] = useState(user?.avatar_url || null);

  const [wAmount, setWAmount] = useState('');
  const [wMethod, setWMethod] = useState('BKASH');
  const [wNumber, setWNumber] = useState('');
  const [dueMethod, setDueMethod] = useState('BKASH');
  const [dueAmount, setDueAmount] = useState('');
  const [dueTrx, setDueTrx] = useState('');

  const [earnTab, setEarnTab] = useState('DAILY');
  const [earnDetail, setEarnDetail] = useState({ daily: [], trips: [] });
  const [refInfo, setRefInfo] = useState({ config: {}, referred_drivers: [] });

  const [returnTrips, setReturnTrips] = useState([]);
  const [rtFrom, setRtFrom] = useState('');
  const [rtTo, setRtTo] = useState('');
  const [rtTime, setRtTime] = useState('Today 10:00 PM');
  const [rtFare, setRtFare] = useState('');
  const [rtNote, setRtNote] = useState('');

  const loadReturnTrips = () => {
    axios.get(`${API}/api/truck/return-trips`).then((r) => setReturnTrips(r.data.return_trips || [])).catch(() => {});
  };

  useEffect(() => {
    if (!screen) return;
    const vKey = dp.vehicle_type || 'BIKE';
    const docCat = getDocCategoryKey(vKey);
    const fallbackList = DEFAULT_DOCS_BY_TYPE[docCat] || DEFAULT_DOCS_BY_TYPE.BIKE;
    setReqDocs(fallbackList);

    axios.get(`${API}/api/settings/public`).then((r) => {
      setPubSettings(r.data || {});
      const remoteList = r.data?.required_docs?.[vKey] || r.data?.required_docs?.[docCat];
      setReqDocs(Array.isArray(remoteList) && remoteList.length > 0 ? remoteList : fallbackList);
    }).catch(() => {});

    if (screen === 'EARNINGS_DETAIL' && token) {
      axios.get(`${API}/api/driver/earnings-detail`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => setEarnDetail(r.data)).catch(() => {});
    }
    if (screen === 'REFER' && token) {
      axios.get(`${API}/api/driver/referral-status`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => setRefInfo(r.data)).catch(() => {});
    }
    if (screen === 'RETURN_TRIPS') loadReturnTrips();
  }, [screen]);

  useEffect(() => {
    if (!screen) return;
    if (user) {
      setPName(user.name || ''); setPPhone(user.phone || ''); setPEmail(user.email || '');
      setPBkash(user.bkash_number || ''); setPNagad(user.nagad_number || '');
      setPAvatar(user.avatar_url || null); setWNumber(user.bkash_number || user.phone || '');
    }
    if (dp) {
      setVType(dp.vehicle_type || 'BIKE'); setVModel(dp.vehicle_model || '');
      setVPlate(dp.plate_number || ''); setVLicense(dp.license_number || '');
      setDocsMap(dp.docs_json || {}); setQrPhoto(dp.qr_photo || null);
    }
    if (Number(wallet?.balance) < 0) setDueAmount(String(Math.abs(Number(wallet.balance)).toFixed(0)));
  }, [screen, user?.id]);

  const saveAll = async (extra = {}) => {
    setLoading(true);
    try {
      await axios.put(`${API}/api/driver/profile`, {
        name: pName.trim(), phone: pPhone.trim(), email: pEmail.trim().toLowerCase(),
        avatar_url: extra.avatar_url !== undefined ? extra.avatar_url : pAvatar,
        bkash_number: pBkash.trim(), nagad_number: pNagad.trim(),
        vehicle_type: vType, vehicle_model: extra.vehicle_model || vModel, plate_number: vPlate, license_number: vLicense,
        docs_json: extra.docs_json || undefined, qr_photo: extra.qr_photo !== undefined ? extra.qr_photo : undefined
      }, { headers: { Authorization: `Bearer ${token}` } });
      await onRefreshUser();
      Alert.alert('Saved', bn ? 'প্রোফাইল, ফোন, ইমেইল ও পেমেন্ট নম্বর সেভ হয়েছে!' : 'Profile, phone, email & payment numbers updated!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Save failed'); }
    setLoading(false);
  };

  const captureDoc = async (useCamera) => {
    try {
      if (useCamera) {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) return Alert.alert('Permission', 'Allow camera access');
      }
      const fn = useCamera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
      const res = await fn({ mediaTypes: ['images'], allowsEditing: true, quality: 0.28, base64: true });
      if (!res.canceled && res.assets[0]?.base64) {
        const b64 = `data:image/jpeg;base64,${res.assets[0].base64}`;
        if (docTarget === 'AVATAR') { setPAvatar(b64); await saveAll({ avatar_url: b64 }); setScreen('PROFILE'); }
        else if (docTarget === 'BANGLA_QR') { setQrPhoto(b64); await saveAll({ qr_photo: b64 }); setScreen('WALLET'); }
        else { setDocsMap({ ...docsMap, [docTarget]: b64 }); await saveAll({ docs_json: { [docTarget]: b64 } }); setScreen('DOCUMENTS'); }
      }
    } catch { Alert.alert('Error', 'Image error'); }
  };

  const submitWithdraw = async () => {
    if (!wAmount || !wNumber) return Alert.alert('Required', 'Enter amount & number');
    setLoading(true);
    try {
      await axios.post(`${API}/api/driver/withdraw`, { amount: Number(wAmount), method: wMethod, account_number: wNumber }, { headers: { Authorization: `Bearer ${token}` } });
      Alert.alert('Success', 'Withdraw request sent!'); setWAmount(''); onReloadWallet();
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const submitDuePay = async () => {
    if (!dueAmount || !dueTrx) return Alert.alert('Required', 'Enter amount & TrxID');
    setLoading(true);
    try {
      await axios.post(`${API}/api/driver/pay-due`, { amount: Number(dueAmount), method: dueMethod, trx_id: dueTrx }, { headers: { Authorization: `Bearer ${token}` } });
      Alert.alert('Submitted', 'Payment submitted! Admin will approve and reactivate your ID.'); setDueTrx(''); onReloadWallet(); setScreen('WALLET');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const postReturnTrip = async () => {
    if (!rtFrom.trim() || !rtTo.trim() || !rtFare) return Alert.alert('Required', bn ? 'কোথা থেকে কোথায় ও ডিসকাউন্ট ভাড়া দিন' : 'Enter from, to and discount fare');
    setLoading(true);
    try {
      await axios.post(`${API}/api/truck/return-trips`, {
        from_address: rtFrom.trim(), to_address: rtTo.trim(), departure_time: rtTime.trim(),
        discount_fare: Number(rtFare), note: rtNote.trim()
      }, { headers: { Authorization: `Bearer ${token}` } });
      setRtFrom(''); setRtTo(''); setRtFare(''); setRtNote('');
      loadReturnTrips();
      Alert.alert('Posted', bn ? 'আপনার Return Trip পোস্ট হয়েছে!' : 'Return trip posted!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const deleteReturnTrip = async (id) => {
    try {
      await axios.delete(`${API}/api/truck/return-trips/${id}`, { headers: { Authorization: `Bearer ${token}` } });
      loadReturnTrips();
    } catch {}
  };

  if (!screen) return null;
  const refCatKey = getDocCategoryKey(dp.vehicle_type);
  const refCat = refInfo.config?.[dp.vehicle_type] || refInfo.config?.[refCatKey] || { bonus: 500, target_trips: 15, days_limit: 30 };
  return (
    <Modal visible={!!screen} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, nightMode && { backgroundColor: '#0F172A' }, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 10) }]}>

        {screen === 'ACCOUNT' && (
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <View style={styles.header}><TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity><Text style={styles.bigHeaderTxt}>{t.account}</Text></View>
            {[
              { lbl: bn ? 'প্রোফাইল ও ফোন/ইমেইল পরিবর্তন' : 'Profile, Phone & Email', sub: `${user?.phone || ''} • ${user?.email || 'Add email'}`, icon: 'account-edit', to: 'PROFILE' },
              { lbl: t.vehicles, sub: `${dp.vehicle_model || dp.vehicle_type} • ${dp.plate_number || ''}`, icon: 'car-cog', to: 'VEHICLES' },
              ...(String(dp.vehicle_type || '').startsWith('TRK_') ? [{ lbl: bn ? 'Return Trip (খালি ফেরত গাড়ি)' : 'Return Trips (Empty Truck)', sub: bn ? 'ডিসকাউন্টে ফিরতি ট্রিপ পোস্ট করুন' : 'Post discounted return route', icon: 'truck-delivery', to: 'RETURN_TRIPS' }] : []),
              { lbl: t.documents, sub: `${reqDocs.length} required`, icon: 'file-document-check', to: 'DOCUMENTS' },
              { lbl: bn ? 'ওয়ালেট, bKash/Nagad ও বাংলা QR' : 'Wallet, bKash/Nagad & Bangla QR', sub: `Bal: ৳${wallet.balance}`, icon: 'qrcode-scan', to: 'WALLET' },
              { lbl: 'Safety Hub (999 & Audio)', sub: 'Emergency & Recording', icon: 'shield-check', fn: () => { onClose(); onOpenSafety(); } },
              { lbl: 'Contact Support', sub: 'Chat, Voice & Call', icon: 'headset', fn: () => { onClose(); onOpenSupport(); } },
              { lbl: t.settings, sub: `${lang === 'en' ? 'English' : 'বাংলা'}`, icon: 'cog', to: 'SETTINGS' }
            ].map((item) => (
              <TouchableOpacity key={item.lbl} style={styles.menuRow} onPress={() => item.fn ? item.fn() : setScreen(item.to)}>
                <View style={styles.menuIconBox}><MaterialCommunityIcons name={item.icon} size={22} color="#00D2B8" /></View>
                <View style={{ flex: 1 }}><Text style={styles.menuTxt}>{item.lbl}</Text><Text style={styles.menuSub}>{item.sub}</Text></View>
                <Ionicons name="chevron-forward" size={18} color="#94a3b8" />
              </TouchableOpacity>
            ))}
            <TouchableOpacity style={{ padding: 20 }} onPress={() => { onClose(); onLogout(); }}><Text style={{ color: '#e11d48', fontSize: 17, fontWeight: '800' }}>{t.signOut}</Text></TouchableOpacity>
          </ScrollView>
        )}

        {screen === 'RETURN_TRIPS' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <TouchableOpacity onPress={() => setScreen('ACCOUNT')}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity>
            <Text style={{ fontSize: 24, fontWeight: '900', marginTop: 10, color: '#0F172A' }}>{bn ? 'Return Trip পোস্ট করুন' : 'Post Return Trip'}</Text>
            <Text style={{ fontSize: 12, color: '#64748b', marginBottom: 14 }}>{bn ? 'খালি গাড়ি ফেরত যাওয়ার পথে ডিসকাউন্ট ভাড়ায় মালামাল নিন' : 'Post discounted return route while heading back empty'}</Text>
            <Text style={styles.lbl}>{bn ? 'কোন জেলা/এলাকা থেকে?' : 'From Location *'}</Text>
            <TextInput style={styles.input} placeholder="e.g. Chattogram GEC" value={rtFrom} onChangeText={setRtFrom} />
            <Text style={styles.lbl}>{bn ? 'কোন জেলা/এলাকায় ফিরবেন?' : 'To Destination *'}</Text>
            <TextInput style={styles.input} placeholder="e.g. Dhaka Tejgaon" value={rtTo} onChangeText={setRtTo} />
            <Text style={styles.lbl}>{bn ? 'কখন রওনা হবেন?' : 'Departure Time'}</Text>
            <TextInput style={styles.input} value={rtTime} onChangeText={setRtTime} />
            <Text style={styles.lbl}>{bn ? 'ডিসকাউন্ট ভাড়া (৳)' : 'Discounted Fare (BDT) *'}</Text>
            <TextInput style={styles.input} keyboardType="numeric" placeholder="5500" value={rtFare} onChangeText={setRtFare} />
            <Text style={styles.lbl}>{bn ? 'অতিরিক্ত তথ্য (ঐচ্ছিক)' : 'Note (Optional)'}</Text>
            <TextInput style={styles.input} placeholder="Open / Covered, max tons..." value={rtNote} onChangeText={setRtNote} />
            <TouchableOpacity style={styles.navyBtn} onPress={postReturnTrip} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{bn ? 'Return Trip পোস্ট করুন' : 'Publish Return Trip'}</Text>}</TouchableOpacity>
            <Text style={{ fontSize: 15, fontWeight: '800', marginBottom: 8 }}>{bn ? 'সক্রিয় Return Trips' : 'Open Return Trips'}</Text>
            {returnTrips.map((rt) => (
              <View key={rt.id} style={styles.tripHistCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <Text style={{ fontWeight: '900', color: '#0F172A' }}>{rt.from_address} → {rt.to_address}</Text>
                  <Text style={{ fontWeight: '900', color: '#059669' }}>৳{rt.discount_fare}</Text>
                </View>
                <Text style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>{rt.vehicle_type} • {rt.departure_time}</Text>
                {rt.driver_id === user?.id && (
                  <TouchableOpacity onPress={() => deleteReturnTrip(rt.id)} style={{ marginTop: 6, alignSelf: 'flex-end' }}>
                    <Text style={{ color: '#e11d48', fontWeight: '800', fontSize: 12 }}>Delete</Text>
                  </TouchableOpacity>
                )}
              </View>
            ))}
          </ScrollView>
        )}

        {screen === 'VEHICLES' && (
          <View style={{ flex: 1 }}>
            <View style={styles.topNav}>
              <TouchableOpacity onPress={() => setScreen('ACCOUNT')}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity>
              <Text style={styles.navTitle}>{t.vehicles}</Text>
              <TouchableOpacity style={styles.addVehBtn} onPress={() => setScreen('ADD_VEHICLE')}><Ionicons name="add" size={16} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '800', fontSize: 12 }}>Edit</Text></TouchableOpacity>
            </View>
            <ScrollView style={{ padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
              <TouchableOpacity style={styles.vehCard} onPress={() => setScreen('DOCUMENTS')}>
                <MaterialCommunityIcons name={getVehIconName(dp.vehicle_type)} size={36} color="#0F172A" />
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 16, fontWeight: '800', color: '#0F172A' }}>{dp.vehicle_model || dp.vehicle_type}</Text>
                  <Text style={{ fontSize: 13, color: '#64748b' }}>{dp.vehicle_type} • {dp.plate_number || 'Add plate'}</Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: dp.is_approved ? '#059669' : '#d97706' }}>{dp.is_approved ? 'Approved' : 'Documents Needed'}</Text>
                </View>
                <Ionicons name="chevron-forward" size={20} color="#475569" />
              </TouchableOpacity>
            </ScrollView>
          </View>
        )}

        {screen === 'ADD_VEHICLE' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <TouchableOpacity onPress={() => setScreen('VEHICLES')}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity>
            <Text style={{ fontSize: 24, fontWeight: '800', marginTop: 14, marginBottom: 12 }}>Vehicle Details</Text>
            <Text style={styles.lbl}>Brand *</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 10 }}>
              {BRANDS.map((b) => <TouchableOpacity key={b} onPress={() => setVMake(b)} style={[styles.miniPill, vMake === b && { backgroundColor: '#0F172A' }]}><Text style={{ color: vMake === b ? '#00D2B8' : '#0F172A', fontSize: 12, fontWeight: '700' }}>{b}</Text></TouchableOpacity>)}
            </ScrollView>
            <TextInput style={styles.input} value={vMake} onChangeText={setVMake} />
            <Text style={styles.lbl}>Model *</Text><TextInput style={styles.input} value={vModel} onChangeText={setVModel} />
            <Text style={styles.lbl}>Year *</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              {YEARS.map((y) => <TouchableOpacity key={y} onPress={() => setVYear(y)} style={[styles.miniPill, vYear === y && { backgroundColor: '#0F172A' }]}><Text style={{ color: vYear === y ? '#A3E635' : '#0F172A', fontSize: 12, fontWeight: '700' }}>{y}</Text></TouchableOpacity>)}
            </ScrollView>
            <Text style={styles.lbl}>Plate Number *</Text><TextInput style={styles.input} value={vPlate} onChangeText={setVPlate} />
            <Text style={styles.lbl}>Driving License</Text><TextInput style={styles.input} value={vLicense} onChangeText={setVLicense} />
            <TouchableOpacity style={styles.navyBtn} onPress={async () => { await saveAll({ vehicle_model: `${vMake} ${vModel} (${vYear})` }); setScreen('DOCUMENTS'); }} disabled={loading}><Text style={styles.navyBtnTxt}>Save & Continue</Text></TouchableOpacity>
          </ScrollView>
        )}

        {screen === 'DOCUMENTS' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <TouchableOpacity onPress={() => setScreen('ACCOUNT')}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity>
            <Text style={{ fontSize: 24, fontWeight: '800', marginTop: 14, color: '#0F172A' }}>{dp.vehicle_type} Documents</Text>
            <Text style={{ fontSize: 13, color: '#475569', marginTop: 4, marginBottom: 16 }}>Required documents configured by Admin:</Text>
            {reqDocs.map((docName) => {
              const done = !!docsMap[docName];
              return (
                <TouchableOpacity key={docName} style={styles.docRow} onPress={() => { setDocTarget(docName); setScreen('DOC_CAPTURE'); }}>
                  <View style={{ flex: 1 }}><Text style={{ fontSize: 16, fontWeight: '700', color: '#0F172A' }}>{docName}</Text><Text style={{ fontSize: 12, color: done ? '#059669' : '#00D2B8', fontWeight: '700', marginTop: 2 }}>{done ? 'Uploaded' : 'Tap to Upload'}</Text></View>
                  <Ionicons name={done ? 'checkmark-circle' : 'chevron-forward'} size={22} color={done ? '#059669' : '#94a3b8'} />
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {screen === 'DOC_CAPTURE' && (
          <View style={{ flex: 1, padding: 20 }}>
            <TouchableOpacity onPress={() => setScreen(docTarget === 'AVATAR' ? 'PROFILE' : docTarget === 'BANGLA_QR' ? 'WALLET' : 'DOCUMENTS')}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity>
            <Text style={{ fontSize: 22, fontWeight: '800', marginTop: 14, color: '#0F172A' }}>Upload {docTarget === 'AVATAR' ? 'Profile Photo' : docTarget === 'BANGLA_QR' ? 'Bangla QR' : docTarget}</Text>
            <View style={styles.docPreviewBox}>
              {(docTarget === 'AVATAR' ? pAvatar : docTarget === 'BANGLA_QR' ? qrPhoto : docsMap[docTarget]) ? (
                <Image source={{ uri: docTarget === 'AVATAR' ? pAvatar : docTarget === 'BANGLA_QR' ? qrPhoto : docsMap[docTarget] }} style={{ width: '100%', height: 220, borderRadius: 12 }} resizeMode="contain" />
              ) : <Ionicons name={docTarget === 'BANGLA_QR' ? 'qr-code-outline' : 'camera-outline'} size={84} color="#94a3b8" />}
            </View>
            <TouchableOpacity style={styles.grayBtn} onPress={() => captureDoc(false)} disabled={loading}><Text style={{ fontWeight: '800', fontSize: 15 }}>Upload from Gallery</Text></TouchableOpacity>
            <TouchableOpacity style={styles.navyBtn} onPress={() => captureDoc(true)} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>Take Photo (Camera)</Text>}</TouchableOpacity>
          </View>
        )}

        {(screen === 'WALLET' || screen === 'PAY_DUE') && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 16 }}>
              <TouchableOpacity onPress={onClose}><Ionicons name="close" size={26} color="#0F172A" /></TouchableOpacity>
              <Text style={{ fontSize: 22, fontWeight: '800', color: '#0F172A' }}>{t.walletBal}</Text>
            </View>
            {dp.due_suspended && (
              <View style={styles.dueSuspendBanner}><Ionicons name="ban" size={22} color="#e11d48" /><View style={{ flex: 1 }}><Text style={{ fontWeight: '900', color: '#be123c', fontSize: 14 }}>{bn ? 'বকেয়ার কারণে আইডি সাময়িক বন্ধ' : 'ID Suspended (Due Limit Reached)'}</Text><Text style={{ fontSize: 11, color: '#9f1239' }}>{bn ? `সর্বনিম্ন ৳${pubSettings.min_due_reactivate_pay || 500} পে করলে অটো চালু হবে।` : `Pay min ৳${pubSettings.min_due_reactivate_pay || 500} below to auto-reactivate.`}</Text></View></View>
            )}
            <View style={styles.walletBox}><Text style={{ color: '#00D2B8', fontSize: 13, fontWeight: '700' }}>{t.walletBal}</Text><Text style={{ fontSize: 34, fontWeight: '900', color: Number(wallet.balance) < 0 ? '#fb7185' : '#A3E635', marginVertical: 4 }}>{wallet.balance}৳</Text><Text style={{ fontSize: 12, color: '#cbd5e1' }}>Today: {wallet.today_earned || 0}৳ • Total: {wallet.total_earned}৳</Text></View>
            <View style={styles.qrUploadCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 10 }}><PaymentLogo method="BKASH" size={30} /><PaymentLogo method="NAGAD" size={30} /><View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15, color: '#0F172A' }}>{bn ? 'ব্যক্তিগত bKash ও Nagad নম্বর' : 'Personal bKash & Nagad'}</Text></View></View>
              <TextInput style={[styles.input, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' }]} placeholder="bKash Number" keyboardType="phone-pad" value={pBkash} onChangeText={setPBkash} />
              <TextInput style={[styles.input, { backgroundColor: '#fff', borderWidth: 1, borderColor: '#e2e8f0' }]} placeholder="Nagad Number" keyboardType="phone-pad" value={pNagad} onChangeText={setPNagad} />
              <TouchableOpacity style={[styles.navyBtn, { marginTop: 2, marginBottom: 0 }]} onPress={() => saveAll()} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{bn ? 'নম্বর সেভ করুন' : 'Save Numbers'}</Text>}</TouchableOpacity>
            </View>
            <View style={styles.qrUploadCard}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><PaymentLogo method="BANGLA_QR" size={40} /><View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15 }}>My Bangla QR</Text><Text style={{ fontSize: 11, color: '#64748b' }}>{qrPhoto ? 'QR Uploaded!' : 'Upload Bangla QR'}</Text></View></View>
              {qrPhoto && <Image source={{ uri: qrPhoto }} style={{ width: 120, height: 120, alignSelf: 'center', marginTop: 10, borderRadius: 10 }} />}
              <TouchableOpacity style={[styles.navyBtn, { marginTop: 10, marginBottom: 0 }]} onPress={() => { setDocTarget('BANGLA_QR'); setScreen('DOC_CAPTURE'); }}><Text style={styles.navyBtnTxt}>{qrPhoto ? 'Change QR' : 'Upload QR'}</Text></TouchableOpacity>
            </View>
            {Number(wallet.balance) < 0 ? (
              <View style={styles.dueCard}>
                <Text style={{ fontSize: 17, fontWeight: '900', color: '#e11d48', marginBottom: 4 }}>{t.dueWarn}: ৳{Math.abs(Number(wallet.balance)).toFixed(2)}</Text>
                <View style={{ flexDirection: 'row', gap: 6, marginVertical: 10 }}>{['BKASH', 'NAGAD', 'BANK'].map((m) => <TouchableOpacity key={m} onPress={() => setDueMethod(m)} style={[styles.chip, dueMethod === m && { backgroundColor: '#0F172A' }]}><PaymentLogo method={m} size={28} /><Text style={{ fontWeight: '800', fontSize: 11, marginTop: 4, color: dueMethod === m ? '#00D2B8' : '#0F172A' }}>{m}</Text></TouchableOpacity>)}</View>
                <View style={styles.merchantBox}>{dueMethod === 'BKASH' && (<><Text style={{ fontWeight: '800' }}>bKash: {pubSettings.bkash_merchant}</Text>{!!pubSettings.bkash_pay_link && <TouchableOpacity style={styles.linkBtn} onPress={() => Linking.openURL(pubSettings.bkash_pay_link)}><Text style={{ color: '#fff', fontWeight: '800' }}>Pay Link</Text></TouchableOpacity>}</>)}{dueMethod === 'NAGAD' && (<><Text style={{ fontWeight: '800' }}>Nagad: {pubSettings.nagad_merchant}</Text>{!!pubSettings.nagad_pay_link && <TouchableOpacity style={[styles.linkBtn, { backgroundColor: '#F37021' }]} onPress={() => Linking.openURL(pubSettings.nagad_pay_link)}><Text style={{ color: '#fff', fontWeight: '800' }}>Pay Link</Text></TouchableOpacity>}</>)}{dueMethod === 'BANK' && <Text style={{ fontWeight: '800' }}>{pubSettings.bank_details}</Text>}</View>
                <TextInput style={styles.input} placeholder="Amount (BDT)" keyboardType="numeric" value={dueAmount} onChangeText={setDueAmount} />
                <TextInput style={styles.input} placeholder="TrxID / Reference" value={dueTrx} onChangeText={setDueTrx} />
                <TouchableOpacity style={styles.navyBtn} onPress={submitDuePay} disabled={loading}><Text style={styles.navyBtnTxt}>Submit Payment Proof</Text></TouchableOpacity>
              </View>
            ) : (
              <>
                <Text style={{ fontSize: 16, fontWeight: '800', marginBottom: 8 }}>{t.cashOut}</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>{['BKASH', 'NAGAD'].map((m) => <TouchableOpacity key={m} onPress={() => { setWMethod(m); setWNumber(m === 'BKASH' ? (pBkash || pPhone) : (pNagad || pPhone)); }} style={[styles.chip, wMethod === m && { backgroundColor: m === 'BKASH' ? '#E2136E' : '#F37021' }]}><Text style={{ color: wMethod === m ? '#fff' : '#0F172A', fontWeight: '800' }}>{m}</Text></TouchableOpacity>)}</View>
                <TextInput style={styles.input} placeholder="Amount (Min 50)" keyboardType="numeric" value={wAmount} onChangeText={setWAmount} />
                <TextInput style={styles.input} placeholder={`${wMethod} Number`} keyboardType="phone-pad" value={wNumber} onChangeText={setWNumber} />
                <TouchableOpacity style={styles.navyBtn} onPress={submitWithdraw} disabled={loading}><Text style={styles.navyBtnTxt}>Withdraw Now</Text></TouchableOpacity>
              </>
            )}
            {duePayments.map((d) => <View key={`d_${d.id}`} style={styles.docRow}><Text style={{ flex: 1 }}>Due Pay {d.method} ({d.trx_id}) • {d.status}</Text><Text style={{ fontWeight: '800', color: '#059669' }}>৳{d.amount}</Text></View>)}
            {withdraws.map((w) => <View key={`w_${w.id}`} style={styles.docRow}><Text style={{ flex: 1 }}>Withdraw {w.method} • {w.status}</Text><Text style={{ fontWeight: '800', color: '#0F172A' }}>৳{w.amount}</Text></View>)}
          </ScrollView>
        )}

        {screen === 'EARNINGS_DETAIL' && (
          <View style={{ flex: 1 }}>
            <View style={styles.topNav}><TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity><Text style={styles.navTitle}>30-Day & Trip History</Text><View style={{ width: 24 }} /></View>
            <View style={styles.tabRow}><TouchableOpacity onPress={() => setEarnTab('DAILY')} style={[styles.tabBtn, earnTab === 'DAILY' && { borderBottomWidth: 3, borderColor: '#00D2B8' }]}><Text style={{ fontWeight: '800' }}>Daily</Text></TouchableOpacity><TouchableOpacity onPress={() => setEarnTab('TRIPS')} style={[styles.tabBtn, earnTab === 'TRIPS' && { borderBottomWidth: 3, borderColor: '#00D2B8' }]}><Text style={{ fontWeight: '800' }}>All Trips ({earnDetail.trips.length})</Text></TouchableOpacity></View>
            <ScrollView style={{ flex: 1, padding: 16 }}>{earnTab === 'DAILY' ? earnDetail.daily.map((d) => <View key={d.day} style={styles.dailyCard}><View><Text style={{ fontWeight: '800' }}>{d.day}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{d.trips} Trips</Text></View><Text style={{ fontWeight: '900', fontSize: 18, color: '#00D2B8' }}>৳{Number(d.total_earning).toFixed(2)}</Text></View>) : earnDetail.trips.map((tr) => <View key={tr.id} style={styles.tripHistCard}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontWeight: '800' }}>#{tr.id} • {tr.ride_type || 'RIDE'} ({tr.payment_method})</Text><Text style={{ fontWeight: '900', color: '#059669' }}>+৳{tr.driver_earning}</Text></View><Text style={{ fontSize: 12, color: '#334155', marginTop: 4 }} numberOfLines={1}>{tr.pickup_address} → {tr.drop_address}</Text></View>)}</ScrollView>
          </View>
        )}

        {(screen === 'PROFILE' || screen === 'PUBLIC_PROFILE') && (
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16, justifyContent: 'space-between' }}><TouchableOpacity onPress={onClose}><Ionicons name="close" size={26} /></TouchableOpacity><Text style={{ fontSize: 18, fontWeight: '800' }}>Profile</Text><TouchableOpacity onPress={() => { setDocTarget('AVATAR'); setScreen('DOC_CAPTURE'); }}><Ionicons name="camera" size={22} color="#00D2B8" /></TouchableOpacity></View>
            <View style={styles.pubBanner}><TouchableOpacity onPress={() => { setDocTarget('AVATAR'); setScreen('DOC_CAPTURE'); }} style={{ alignItems: 'center' }}>{pAvatar ? <Image source={{ uri: pAvatar }} style={{ width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: '#00D2B8' }} /> : <View style={styles.bigAvatar}><Ionicons name="person" size={40} color="#00D2B8" /></View>}</TouchableOpacity><Text style={{ color: '#fff', fontSize: 22, fontWeight: '800', marginTop: 6 }}>{user?.name}</Text></View>
            <View style={{ padding: 20 }}>
              <Text style={styles.lbl}>Full Name</Text><TextInput style={styles.input} value={pName} onChangeText={setPName} />
              <Text style={styles.lbl}>Mobile Number</Text><TextInput style={styles.input} keyboardType="phone-pad" value={pPhone} onChangeText={setPPhone} />
              <Text style={styles.lbl}>Email Address</Text><TextInput style={styles.input} keyboardType="email-address" autoCapitalize="none" value={pEmail} onChangeText={setPEmail} />
              <Text style={styles.lbl}>Personal bKash</Text><TextInput style={styles.input} keyboardType="phone-pad" value={pBkash} onChangeText={setPBkash} />
              <Text style={styles.lbl}>Personal Nagad</Text><TextInput style={styles.input} keyboardType="phone-pad" value={pNagad} onChangeText={setPNagad} />
              <TouchableOpacity style={styles.navyBtn} onPress={() => saveAll()} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>Save Profile Changes</Text>}</TouchableOpacity>
            </View>
          </ScrollView>
        )}

        {screen === 'SETTINGS' && (
          <ScrollView style={{ flex: 1, padding: 20 }}>
            <TouchableOpacity onPress={() => setScreen('ACCOUNT')}><Ionicons name="arrow-back" size={24} color="#0F172A" /></TouchableOpacity>
            <Text style={{ fontSize: 28, fontWeight: '800', marginVertical: 14, color: '#0F172A' }}>{t.settings}</Text>
            <TouchableOpacity style={styles.docRow} onPress={() => setLang(lang === 'bn' ? 'en' : 'bn')}><Ionicons name="globe-outline" size={22} color="#0F172A" /><View style={{ flex: 1, marginLeft: 12 }}><Text style={{ fontWeight: '700', fontSize: 16 }}>{t.language}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{lang === 'bn' ? 'বাংলা' : 'English'}</Text></View></TouchableOpacity>
            <TouchableOpacity style={styles.docRow} onPress={() => setNightMode(!nightMode)}><Ionicons name="moon-outline" size={22} color="#0F172A" /><View style={{ flex: 1, marginLeft: 12 }}><Text style={{ fontWeight: '700', fontSize: 16 }}>{t.nightMode}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{nightMode ? 'ON' : 'OFF'}</Text></View></TouchableOpacity>
            <View style={styles.docRow}><Ionicons name="mic-outline" size={22} color="#0F172A" /><View style={{ flex: 1, marginLeft: 12 }}><Text style={{ fontWeight: '700', fontSize: 16 }}>Trip Auto Audio Record</Text></View><Switch value={!!recordOnTrip} onValueChange={setRecordOnTrip} trackColor={{ true: '#00D2B8' }} /></View>
          </ScrollView>
        )}

        {screen === 'REFER' && (
          <ScrollView style={{ flex: 1, padding: 20 }}>
            <TouchableOpacity onPress={onClose}><Ionicons name="close" size={26} color="#0F172A" /></TouchableOpacity>
            <Text style={{ fontSize: 26, fontWeight: '900', marginTop: 12, color: '#0F172A' }}>Refer {dp.vehicle_type} Drivers</Text>
            <View style={styles.walletBox}><Text style={{ color: '#A3E635', fontSize: 22, fontWeight: '900' }}>Earn ৳{refCat.bonus} Bonus!</Text><Text style={{ color: '#cbd5e1', fontSize: 13, marginTop: 6 }}>Same category ({dp.vehicle_type}) completes {refCat.target_trips} trips within {refCat.days_limit} days!</Text></View>
            <TouchableOpacity style={styles.navyBtn} onPress={() => Share.share({ message: `Join Zoddir Driver (${dp.vehicle_type})! Referral Phone: ${user?.phone}` })}><Text style={styles.navyBtnTxt}>Share Referral Code</Text></TouchableOpacity>
            {refInfo.referred_drivers.map((rd) => <View key={rd.id} style={styles.dailyCard}><View><Text style={{ fontWeight: '800' }}>{rd.name} ({rd.vehicle_key})</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{rd.completed_trips} / {rd.referral_target_trips} trips</Text></View><Text style={{ fontWeight: '900', color: rd.referral_bonus_paid ? '#059669' : '#d97706' }}>{rd.referral_bonus_paid ? 'Paid' : 'In Progress'}</Text></View>)}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' }, header: { padding: 20 }, bigHeaderTxt: { fontSize: 28, fontWeight: '800', marginTop: 12, color: '#0F172A' },
  topNav: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  navTitle: { fontSize: 18, fontWeight: '800', color: '#0F172A' },
  menuRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 20, paddingVertical: 16, borderBottomWidth: 1, borderColor: '#f8fafc' },
  menuIconBox: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  menuTxt: { fontSize: 16, fontWeight: '700', color: '#0F172A' }, menuSub: { fontSize: 12, color: '#64748b' },
  addVehBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#00D2B8', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 20 },
  vehCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 16, borderRadius: 16, borderWidth: 1.5, borderColor: '#00D2B8', backgroundColor: '#f8fafc' },
  chip: { flex: 1, backgroundColor: '#f1f5f9', padding: 12, borderRadius: 10, alignItems: 'center' },
  miniPill: { backgroundColor: '#f1f5f9', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, marginRight: 8 },
  lbl: { fontSize: 13, fontWeight: '700', color: '#334155', marginBottom: 4 }, input: { backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12, marginBottom: 12, fontSize: 15 },
  navyBtn: { backgroundColor: '#0F172A', padding: 15, borderRadius: 14, alignItems: 'center', marginTop: 8, marginBottom: 16 },
  navyBtnTxt: { color: '#00D2B8', fontWeight: '800', fontSize: 15 }, grayBtn: { backgroundColor: '#f1f5f9', padding: 15, borderRadius: 12, alignItems: 'center', marginTop: 12 },
  docRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  docPreviewBox: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: '#f8fafc', borderRadius: 16, marginVertical: 20, padding: 12 },
  walletBox: { backgroundColor: '#0F172A', padding: 20, borderRadius: 18, marginBottom: 16, borderWidth: 1.5, borderColor: '#00D2B8' },
  dueSuspendBanner: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#ffe4e6', borderWidth: 1.5, borderColor: '#e11d48', padding: 12, borderRadius: 14, marginBottom: 12 },
  qrUploadCard: { backgroundColor: '#f8fafc', padding: 16, borderRadius: 18, borderWidth: 1.5, borderColor: '#00D2B8', marginBottom: 16 },
  dueCard: { backgroundColor: '#fff1f2', padding: 16, borderRadius: 18, borderWidth: 1, borderColor: '#fecdd3', marginBottom: 20 },
  merchantBox: { backgroundColor: '#fff', padding: 14, borderRadius: 14, marginBottom: 12, borderWidth: 1, borderColor: '#e2e8f0' },
  linkBtn: { backgroundColor: '#E2136E', padding: 12, borderRadius: 10, alignItems: 'center', marginTop: 8 },
  pubBanner: { backgroundColor: '#0F172A', paddingVertical: 28, alignItems: 'center' },
  bigAvatar: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#0F172A', borderWidth: 2, borderColor: '#00D2B8', alignItems: 'center', justifyContent: 'center' },
  statCard: { flex: 1, backgroundColor: '#f8fafc', padding: 16, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', alignItems: 'center' },
  tabRow: { flexDirection: 'row', borderBottomWidth: 1, borderColor: '#e2e8f0' }, tabBtn: { flex: 1, paddingVertical: 12, alignItems: 'center' },
  dailyCard: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', backgroundColor: '#f8fafc', padding: 14, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 8 },
  tripHistCard: { backgroundColor: '#f8fafc', padding: 14, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 }
});