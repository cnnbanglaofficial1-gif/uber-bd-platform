import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet, Text, View, Modal, TouchableOpacity, TextInput,
  ScrollView, Image, Alert, ActivityIndicator, Linking, PanResponder
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import LeafletMap from './LeafletMap';

const BLOOD_GROUPS = ['ALL', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const COMPONENTS = [{ k: 'ALL', l: 'All' }, { k: 'WHOLE', l: 'Whole' }, { k: 'PLATELETS', l: 'Platelets' }, { k: 'PLASMA', l: 'Plasma' }];

function formatAgeText(dtStr, bn) {
  if (!dtStr) return bn ? 'এইমাত্র' : 'Just now';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(dtStr).getTime()) / 60000));
  if (mins < 60) return bn ? `${mins} মিনিট আগে` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return bn ? `${hrs} ঘণ্টা আগে` : `${hrs}h ago`;
  return bn ? `${Math.floor(hrs / 24)} দিন আগে` : `${Math.floor(hrs / 24)}d ago`;
}

function RadiusSlider({ value, onChange, onRelease }) {
  const trackWidth = useRef(260);
  const valRef = useRef(value);
  valRef.current = value;
  const updateFromX = (x, release = false) => {
    const pct = Math.max(0, Math.min(1, x / Math.max(100, trackWidth.current)));
    const nextKm = Math.max(1, Math.min(200, Math.round(1 + pct * 199)));
    onChange(nextKm);
    if (release && onRelease) onRelease(nextKm);
  };
  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => updateFromX(e.nativeEvent.locationX, false),
    onPanResponderMove: (e) => updateFromX(e.nativeEvent.locationX, false),
    onPanResponderRelease: (e) => updateFromX(e.nativeEvent.locationX, true)
  })).current;
  const pct = ((value - 1) / 199) * 100;
  return (
    <View style={styles.sliderBox} {...pan.panHandlers} onLayout={(e) => { trackWidth.current = e.nativeEvent.layout.width; }}>
      <View style={styles.sliderBgTrack}>
        <View style={[styles.sliderFillTrack, { width: `${pct}%` }]} />
      </View>
      <View style={[styles.sliderThumb, { left: `${Math.min(93, Math.max(0, pct - 3))}%` }]} />
    </View>
  );
}

export default function BloodHospitalModal({
  visible, onClose, user, token, API, pickup, lang, onQuickParcelTo, onQuickAmbulanceTo
}) {
  const insets = useSafeAreaInsets();
  const bn = lang === 'bn';
  const [subTab, setSubTab] = useState('SEARCH');
  const [bloodGroup, setBloodGroup] = useState('ALL');
  const [component, setComponent] = useState('ALL');
  const [radiusKm, setRadiusKm] = useState(15);
  const [query, setQuery] = useState('');
  const [locQuery, setLocQuery] = useState('');
  const [locResults, setLocResults] = useState([]);
  const [searchCenter, setSearchCenter] = useState(pickup || { lat: 23.8103, lng: 90.4125 });
  const [centerLabel, setCenterLabel] = useState(bn ? 'বর্তমান অবস্থান (GPS)' : 'Current GPS Location');
  const [showMap, setShowMap] = useState(false);

  const [hospitals, setHospitals] = useState([]);
  const [myAppts, setMyAppts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selectedHosp, setSelectedHosp] = useState(null);

  const [bookDoc, setBookDoc] = useState(null);
  const [patName, setPatName] = useState(user?.name || '');
  const [patPhone, setPatPhone] = useState(user?.phone || '');
  const [apptDate, setApptDate] = useState('Today');
  const [apptNotes, setApptNotes] = useState('');
  const locTimer = useRef(null);

  const fetchHospitals = async (overrideRad = null, overrideCenter = null) => {
    setLoading(true);
    const ctr = overrideCenter || searchCenter;
    try {
      const res = await axios.get(`${API}/api/public/blood-hospitals`, {
        params: { lat: ctr?.lat || 23.8103, lng: ctr?.lng || 90.4125, radius_km: overrideRad || radiusKm, blood_group: bloodGroup, component, q: query.trim() }
      });
      setHospitals(res.data.hospitals || []);
    } catch { setHospitals([]); }
    setLoading(false);
  };

  const searchCenterPlaces = (txt) => {
    setLocQuery(txt);
    if (locTimer.current) clearTimeout(locTimer.current);
    if (txt.trim().length < 2) { setLocResults([]); return; }
    locTimer.current = setTimeout(async () => {
      try {
        const res = await axios.get(`${API}/api/places/search?q=${encodeURIComponent(txt)}&lat=${searchCenter.lat}&lng=${searchCenter.lng}`);
        setLocResults(res.data.places || []);
      } catch { setLocResults([]); }
    }, 200);
  };

  const fetchMyAppts = async () => {
    if (!token) return;
    try { const res = await axios.get(`${API}/api/appointments/my`, { headers: { Authorization: `Bearer ${token}` } }); setMyAppts(res.data.appointments || []); } catch {}
  };

  useEffect(() => {
    if (!visible) return;
    if (user) { if (!patName) setPatName(user.name || ''); if (!patPhone) setPatPhone(user.phone || ''); }
    fetchHospitals();
    if (subTab === 'APPTS') fetchMyAppts();
  }, [visible, bloodGroup, component, subTab]);

  const submitAppointment = async () => {
    if (!bookDoc || !selectedHosp || !patName.trim() || !patPhone.trim()) return Alert.alert('Required', bn ? 'রোগীর নাম ও মোবাইল নম্বর দিন' : 'Enter patient name & mobile');
    setLoading(true);
    try {
      await axios.post(`${API}/api/appointments`, {
        hospital_id: selectedHosp.id, doctor_id: bookDoc.id,
        patient_name: patName.trim(), patient_phone: patPhone.trim(),
        appointment_date: apptDate.trim() || 'Today', notes: apptNotes.trim()
      }, { headers: { Authorization: `Bearer ${token}` } });
      setBookDoc(null); setApptNotes('');
      Alert.alert(bn ? 'বুকিং সম্পন্ন' : 'Booked!', bn ? 'ডাক্তার অ্যাপয়েন্টমেন্ট রিকোয়েস্ট পাঠানো হয়েছে!' : 'Doctor appointment requested!');
      fetchMyAppts();
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Booking failed'); }
    setLoading(false);
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Math.max(insets.top + 4, 14), paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={styles.topHeader}>
          <TouchableOpacity onPress={() => { if (selectedHosp) setSelectedHosp(null); else onClose(); }}>
            <Ionicons name="arrow-back" size={26} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: '900' }} numberOfLines={1}>{selectedHosp ? selectedHosp.name : (bn ? 'ব্লাড ফাইন্ডার ও হাসপাতাল' : 'Blood Finder & Hospitals')}</Text>
            <Text style={{ color: '#A3E635', fontSize: 11, fontWeight: '700' }}>{bn ? 'লাইভ ব্লাড স্টক, ICU/NICU ও ডাক্তার অ্যাপয়েন্টমেন্ট' : 'Live Blood Stock, ICU/NICU & Doctor Appointments'}</Text>
          </View>
        </View>

        {!selectedHosp && (
          <View style={styles.tabBar}>
            <TouchableOpacity onPress={() => setSubTab('SEARCH')} style={[styles.subTab, subTab === 'SEARCH' && styles.subTabActive]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="water" size={16} color="#e11d48" /><Text style={{ fontWeight: '800', color: subTab === 'SEARCH' ? '#0F172A' : '#64748b' }}>{bn ? 'রক্ত ও হাসপাতাল' : 'Find Blood & Hospitals'}</Text></View>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => setSubTab('APPTS')} style={[styles.subTab, subTab === 'APPTS' && styles.subTabActive]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="calendar" size={16} color="#00D2B8" /><Text style={{ fontWeight: '800', color: subTab === 'APPTS' ? '#0F172A' : '#64748b' }}>{bn ? 'আমার অ্যাপয়েন্টমেন্ট' : 'My Appointments'}</Text></View>
            </TouchableOpacity>
          </View>
        )}

        {selectedHosp ? (
          <ScrollView style={{ flex: 1, padding: 16 }} showsVerticalScrollIndicator={false}>
            <View style={styles.hospDetailHero}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                {selectedHosp.logo_url ? <Image source={{ uri: selectedHosp.logo_url }} style={styles.heroLogo} /> : <View style={styles.heroLogoPh}><MaterialCommunityIcons name="hospital-building" size={24} color="#00D2B8" /></View>}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 19, fontWeight: '900', color: '#fff', flexShrink: 1 }}>{selectedHosp.name}</Text>
                    {selectedHosp.is_verified && <View style={styles.verBadge}><Ionicons name="checkmark-circle" size={13} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 10 }}>Verified</Text></View>}
                  </View>
                  <Text style={{ color: '#cbd5e1', fontSize: 12, marginTop: 2 }}>{selectedHosp.address} • {selectedHosp.distance_km} km</Text>
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <TouchableOpacity style={styles.heroBtn} onPress={() => Linking.openURL(`tel:${selectedHosp.emergency_phone || selectedHosp.phone}`)}><Ionicons name="call" size={16} color="#0F172A" /><Text style={styles.heroBtnTxt}>{bn ? 'কল করুন' : 'Call'}</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.heroBtn, { backgroundColor: '#00D2B8' }]} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selectedHosp.lat},${selectedHosp.lng}`)}><Ionicons name="navigate" size={16} color="#0F172A" /><Text style={styles.heroBtnTxt}>{bn ? 'ম্যাপ' : 'Directions'}</Text></TouchableOpacity>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity style={styles.crossBtn} onPress={() => { onClose(); onQuickParcelTo && onQuickParcelTo(selectedHosp); }}><MaterialCommunityIcons name="motorbike" size={18} color="#00D2B8" /><Text style={{ color: '#fff', fontWeight: '800', fontSize: 11, flex: 1 }}>{bn ? 'বাইক পার্সেলে রক্ত আনুন' : 'Book Bike Parcel to Collect Blood'}</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.crossBtn, { borderColor: '#fb7185' }]} onPress={() => { onClose(); onQuickAmbulanceTo && onQuickAmbulanceTo(selectedHosp); }}><MaterialCommunityIcons name="ambulance" size={18} color="#fb7185" /><Text style={{ color: '#fff', fontWeight: '800', fontSize: 11, flex: 1 }}>{bn ? 'রাইড / অ্যাম্বুলেন্স বুক' : 'Book Ride / Ambulance'}</Text></TouchableOpacity>
            </View>

            <View style={styles.secRow}><Ionicons name="water" size={17} color="#e11d48" /><Text style={styles.secHeading}>{bn ? 'লাইভ ব্লাড স্টক' : 'Live Blood Stock'} ({formatAgeText(selectedHosp.last_stock_update, bn)})</Text></View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(selectedHosp.stocks || []).map((st) => (
                <View key={st.id} style={styles.stockChip}><Text style={{ fontSize: 16, fontWeight: '900', color: '#e11d48' }}>{st.blood_group} • {st.bags} {bn ? 'ব্যাগ' : 'Bags'}</Text><Text style={{ fontSize: 10, fontWeight: '700', color: '#0F172A' }}>{st.component} • {formatAgeText(st.collected_at, bn)}</Text></View>
              ))}
              {(!selectedHosp.stocks || selectedHosp.stocks.length === 0) && <Text style={{ color: '#64748b' }}>No blood stock listed</Text>}
            </View>

            {selectedHosp.is_verified ? (
              <>
                <View style={styles.secRow}><MaterialCommunityIcons name="bed" size={18} color="#0F172A" /><Text style={styles.secHeading}>{bn ? 'লাইভ শয্যা ও ICU / NICU' : 'Live Hospital Beds, ICU & NICU'}</Text></View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {[{ l: 'General Beds', a: selectedHosp.avail_beds, t: selectedHosp.total_beds, c: '#0F172A' }, { l: 'ICU', a: selectedHosp.avail_icu, t: selectedHosp.total_icu, c: '#e11d48' }, { l: 'NICU', a: selectedHosp.avail_nicu, t: selectedHosp.total_nicu, c: '#0284c7' }, { l: 'CCU', a: selectedHosp.avail_ccu, t: selectedHosp.total_ccu, c: '#d97706' }].map((b) => (
                    <View key={b.l} style={styles.bedBox}><Text style={{ fontSize: 11, fontWeight: '800', color: b.c }}>{b.l}</Text><Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A' }}>{b.a || 0} <Text style={{ fontSize: 12, color: '#64748b' }}>/ {b.t || 0}</Text></Text></View>
                  ))}
                </View>

                <View style={styles.secRow}><MaterialCommunityIcons name="doctor" size={18} color="#00D2B8" /><Text style={styles.secHeading}>{bn ? 'ডাক্তার তালিকা ও অ্যাপয়েন্টমেন্ট' : 'Doctors & Live Availability'}</Text></View>
                {(selectedHosp.doctors || []).map((doc) => (
                  <View key={doc.id} style={styles.docCard}>
                    {doc.photo_url ? <Image source={{ uri: doc.photo_url }} style={styles.docPhoto} /> : <View style={styles.docPhotoPh}><Ionicons name="person" size={24} color="#00D2B8" /></View>}
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                        <Text style={{ fontSize: 15, fontWeight: '900', color: '#0F172A', flex: 1 }}>{doc.name}</Text>
                        <View style={[styles.liveDotBadge, { backgroundColor: doc.is_online ? '#dcfce7' : '#ffe4e6' }]}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: doc.is_online ? '#16a34a' : '#e11d48' }} /><Text style={{ fontSize: 10, fontWeight: '900', color: doc.is_online ? '#15803d' : '#be123c' }}>{doc.is_online ? 'Online' : 'Offline'}</Text></View>
                      </View>
                      <Text style={{ fontSize: 12, color: '#0284c7', fontWeight: '700' }}>{doc.specialty} {doc.qualification ? `• ${doc.qualification}` : ''}</Text>
                      <Text style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>Fee: ৳{doc.fee} • {doc.schedule_text || 'Daily'}</Text>
                      <TouchableOpacity style={styles.bookDocBtn} onPress={() => setBookDoc(doc)}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{bn ? 'অ্যাপয়েন্টমেন্ট বুক করুন' : 'Book Appointment'}</Text></TouchableOpacity>
                    </View>
                  </View>
                ))}
              </>
            ) : (
              <View style={styles.unverNote}><Ionicons name="information-circle" size={18} color="#d97706" /><Text style={{ fontSize: 12, color: '#92400e', flex: 1 }}>{bn ? 'Unverified ব্লাড ব্যাংক — শুধু রক্তের স্টক তথ্য দেখানো হচ্ছে।' : 'Unverified — only Blood Bank stock is shown.'}</Text></View>
            )}
          </ScrollView>
        ) : subTab === 'APPTS' ? (
      <ScrollView style={{ flex: 1, padding: 16 }}>
            {myAppts.map((ap) => (
              <View key={ap.id} style={styles.hospCard}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontWeight: '900', fontSize: 15, color: '#0F172A' }}>{ap.doctor_name || 'Doctor'}</Text><View style={[styles.verBadge, { backgroundColor: ap.status === 'CONFIRMED' ? '#A3E635' : ap.status === 'CANCELLED' ? '#fecdd3' : '#e2e8f0' }]}><Text style={{ fontSize: 10, fontWeight: '900', color: '#0F172A' }}>{ap.status}</Text></View></View>
                <Text style={{ fontSize: 12, color: '#0284c7', fontWeight: '700', marginTop: 2 }}>{ap.hospital_name} • {ap.specialty || ''}</Text>
                <Text style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>Patient: {ap.patient_name} ({ap.patient_phone}) • Date: {ap.appointment_date}</Text>
                <Text style={{ fontSize: 11, color: '#059669', fontWeight: '800', marginTop: 4 }}>Fee: ৳{ap.fee || 0} • Doctor: {ap.is_online ? 'Online' : 'Offline'}</Text>
              </View>
            ))}
            {myAppts.length === 0 && <Text style={{ color: '#64748b', textAlign: 'center', marginTop: 40 }}>{bn ? 'কোনো অ্যাপয়েন্টমেন্ট বুক করা হয়নি' : 'No appointments booked yet.'}</Text>}
          </ScrollView>
        ) : (
          <ScrollView style={{ flex: 1, padding: 14 }} keyboardShouldPersistTaps="handled">
            {/* LIVE LOCATION SEARCH */}
            <View style={styles.locCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}>
                  <Ionicons name="location" size={16} color="#00D2B8" />
                  <Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A', flex: 1 }} numberOfLines={1}>{centerLabel}</Text>
                </View>
                <TouchableOpacity style={styles.gpsResetBtn} onPress={() => { const g = pickup || { lat: 23.8103, lng: 90.4125 }; setSearchCenter(g); setCenterLabel(bn ? 'বর্তমান অবস্থান (GPS)' : 'Current GPS Location'); setLocQuery(''); setLocResults([]); fetchHospitals(radiusKm, g); }}>
                  <Ionicons name="locate" size={14} color="#0F172A" /><Text style={{ fontSize: 11, fontWeight: '900', color: '#0F172A' }}>GPS</Text>
                </TouchableOpacity>
              </View>
              <TextInput style={styles.locInput} placeholder={bn ? 'এলাকার নাম লিখে লোকেশন সেট করুন (যেমন: মিরপুর, উত্তরা)...' : 'Set search location (e.g. Mirpur, Uttara, Sylhet)...'} value={locQuery} onChangeText={searchCenterPlaces} />
              {locResults.slice(0, 4).map((p, i) => (
                <TouchableOpacity key={i} style={styles.locDropRow} onPress={() => { const nc = { lat: p.lat, lng: p.lng }; setSearchCenter(nc); setCenterLabel(p.name); setLocQuery(p.name); setLocResults([]); fetchHospitals(radiusKm, nc); }}>
                  <Ionicons name="pin" size={15} color="#00D2B8" />
                  <View style={{ flex: 1 }}><Text style={{ fontSize: 13, fontWeight: '800', color: '#0F172A' }}>{p.name}</Text><Text style={{ fontSize: 10, color: '#64748b' }} numberOfLines={1}>{p.subtitle}</Text></View>
                </TouchableOpacity>
              ))}
            </View>

            <View style={styles.searchRow}>
              <Ionicons name="search" size={18} color="#64748b" />
              <TextInput style={{ flex: 1, fontSize: 14, color: '#0F172A' }} placeholder={bn ? 'হাসপাতালের নাম খুঁজুন...' : 'Filter by hospital name...'} value={query} onChangeText={setQuery} onSubmitEditing={() => fetchHospitals()} />
              <TouchableOpacity style={styles.goSearchBtn} onPress={() => fetchHospitals()}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>{bn ? 'খুঁজুন' : 'Find'}</Text></TouchableOpacity>
            </View>

            <View style={styles.filterHeader}><Ionicons name="water" size={15} color="#e11d48" /><Text style={styles.filterLbl}>{bn ? 'রক্তের গ্রুপ বেছে নিন' : 'Blood Group'}</Text></View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
              {BLOOD_GROUPS.map((g) => <TouchableOpacity key={g} onPress={() => setBloodGroup(g)} style={[styles.pillBtn, bloodGroup === g && styles.pillBloodActive]}><Text style={{ fontWeight: '900', fontSize: 12, color: bloodGroup === g ? '#fff' : '#0F172A' }}>{g}</Text></TouchableOpacity>)}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>
              {COMPONENTS.map((c) => <TouchableOpacity key={c.k} onPress={() => setComponent(c.k)} style={[styles.compBtn, component === c.k && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 11, fontWeight: '800', color: component === c.k ? '#00D2B8' : '#475569' }}>{c.l}</Text></TouchableOpacity>)}
            </View>

            {/* CUSTOM 1 - 200 KM RADIUS SLIDER + MAP TOGGLE */}
            <View style={styles.sliderCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
                  <MaterialCommunityIcons name="radar" size={17} color="#00D2B8" />
                  <Text style={{ fontSize: 13, fontWeight: '900', color: '#0F172A' }}>{bn ? `কাস্টম রেডিয়াস: ${radiusKm} কিমি` : `Radius: ${radiusKm} km`}</Text>
                </View>
                <TouchableOpacity style={styles.mapToggleBtn} onPress={() => setShowMap(!showMap)}>
                  <Ionicons name={showMap ? 'list' : 'map'} size={14} color="#0F172A" />
                  <Text style={{ fontSize: 11, fontWeight: '900', color: '#0F172A' }}>{showMap ? 'List' : 'Live Map'}</Text>
                </TouchableOpacity>
              </View>
              <RadiusSlider value={radiusKm} onChange={setRadiusKm} onRelease={(km) => fetchHospitals(km)} />
              <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={styles.rangeHint}>1 km</Text><Text style={styles.rangeHint}>50 km</Text><Text style={styles.rangeHint}>100 km</Text><Text style={styles.rangeHint}>200 km</Text></View>
            </View>

            {showMap && (
              <View style={styles.mapPreviewWrap}>
                <LeafletMap pickup={searchCenter} nearbyDrivers={hospitals.map((h) => ({ id: h.id, lat: h.lat, lng: h.lng, vehicle_type: h.is_verified ? 'AMB_ICU' : 'AMB_NON_AC' }))} />
              </View>
            )}

            {loading && <ActivityIndicator color="#00D2B8" style={{ marginVertical: 14 }} />}

            {hospitals.map((h) => (
              <TouchableOpacity key={h.id} activeOpacity={0.9} style={[styles.hospCard, h.is_verified && { borderColor: '#00D2B8', borderWidth: 1.5 }]} onPress={() => setSelectedHosp(h)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {h.logo_url ? <Image source={{ uri: h.logo_url }} style={styles.cardLogo} /> : <View style={styles.cardLogoPh}><MaterialCommunityIcons name="hospital-building" size={20} color="#00D2B8" /></View>}
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 16, fontWeight: '900', color: '#0F172A', flex: 1 }} numberOfLines={1}>{h.name}</Text>
                      {h.is_verified && <View style={styles.verBadge}><Ionicons name="checkmark-circle" size={12} color="#0F172A" /><Text style={{ fontSize: 10, fontWeight: '900', color: '#0F172A' }}>Verified</Text></View>}
                    </View>
                    <Text style={{ fontSize: 12, color: '#64748b', marginTop: 1 }}>{h.address} • <Text style={{ color: '#059669', fontWeight: '900' }}>{h.distance_km} km away</Text></Text>
                    <Text style={{ fontSize: 10, color: '#94a3b8' }}>Updated: {formatAgeText(h.last_stock_update, bn)}</Text>
                  </View>
                </View>

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
                  {(h.stocks || []).slice(0, 8).map((s) => (
                    <View key={s.id} style={styles.miniStock}><Text style={{ fontSize: 11, fontWeight: '900', color: '#e11d48' }}>{s.blood_group} ({s.component}): {s.bags} {bn ? 'ব্যাগ' : 'Bags'}</Text></View>
                  ))}
                  {(!h.stocks || h.stocks.length === 0) && <Text style={{ fontSize: 11, color: '#94a3b8' }}>No blood bags listed</Text>}
                </View>

                {h.is_verified && (
                  <View style={styles.verSummaryRow}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#0F172A' }}>Beds: {h.avail_beds || 0} • ICU: {h.avail_icu || 0} • NICU: {h.avail_nicu || 0} • {h.doctors?.length || 0} Docs</Text>
                  </View>
                )}

                <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
                  <TouchableOpacity style={styles.smActionBtn} onPress={() => Linking.openURL(`tel:${h.emergency_phone || h.phone}`)}><Ionicons name="call" size={14} color="#0F172A" /><Text style={styles.smActionTxt}>{bn ? 'কল' : 'Call'}</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.smActionBtn, { backgroundColor: '#f1f5f9' }]} onPress={() => { onClose(); onQuickParcelTo && onQuickParcelTo(h); }}><MaterialCommunityIcons name="motorbike" size={14} color="#0F172A" /><Text style={styles.smActionTxt}>{bn ? 'পার্সেল' : 'Bike Parcel'}</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.smActionBtn, { backgroundColor: '#0F172A' }]} onPress={() => setSelectedHosp(h)}><Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 11 }}>{h.is_verified ? (bn ? 'বেড ও ডাক্তার →' : 'Beds & Docs →') : (bn ? 'বিস্তারিত →' : 'Details →')}</Text></TouchableOpacity>
                </View>
              </TouchableOpacity>
            ))}

            {!loading && hospitals.length === 0 && <Text style={{ color: '#64748b', textAlign: 'center', marginTop: 30 }}>{bn ? `${radiusKm} কিমির মধ্যে কোনো ফলাফল নেই` : `No hospitals found within ${radiusKm} km`}</Text>}
            <View style={{ height: 30 }} />
          </ScrollView>
        )}

        <Modal visible={!!bookDoc} transparent animationType="slide" onRequestClose={() => setBookDoc(null)}>
          <View style={styles.modalBg}><View style={styles.bookCard}>
            <Text style={{ fontSize: 18, fontWeight: '900', color: '#0F172A' }}>{bn ? 'ডাক্তার অ্যাপয়েন্টমেন্ট' : 'Book Appointment'}</Text>
            <Text style={{ fontSize: 13, color: '#0284c7', fontWeight: '700', marginBottom: 12 }}>{bookDoc?.name} • Fee: ৳{bookDoc?.fee}</Text>
            <TextInput style={styles.input} placeholder={bn ? 'রোগীর নাম *' : 'Patient Name *'} value={patName} onChangeText={setPatName} />
            <TextInput style={styles.input} placeholder={bn ? 'মোবাইল নম্বর *' : 'Mobile Number *'} keyboardType="phone-pad" value={patPhone} onChangeText={setPatPhone} />
            <TextInput style={styles.input} placeholder={bn ? 'তারিখ (Today / Tomorrow)' : 'Date (e.g. Today)'} value={apptDate} onChangeText={setApptDate} />
            <TextInput style={styles.input} placeholder={bn ? 'নোট (ঐচ্ছিক)' : 'Notes (Optional)'} value={apptNotes} onChangeText={setApptNotes} />
            <TouchableOpacity style={styles.navyBtn} onPress={submitAppointment} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 15 }}>{bn ? 'কনফার্ম করুন' : 'Confirm Booking'}</Text>}</TouchableOpacity>
            <TouchableOpacity style={{ padding: 10, alignItems: 'center' }} onPress={() => setBookDoc(null)}><Text style={{ fontWeight: '700', color: '#64748b' }}>Cancel</Text></TouchableOpacity>
          </View></View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' },
  topHeader: { backgroundColor: '#0F172A', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tabBar: { flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#e2e8f0' },
  subTab: { flex: 1, paddingVertical: 12, alignItems: 'center' }, subTabActive: { borderBottomWidth: 3, borderColor: '#00D2B8' },
  locCard: { backgroundColor: '#fff', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 8 },
  locInput: { backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, fontSize: 13, color: '#0F172A' },
  gpsResetBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#A3E635', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  locDropRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  goSearchBtn: { backgroundColor: '#00D2B8', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  filterHeader: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 6 },
  filterLbl: { fontSize: 12, fontWeight: '800', color: '#334155' },
  pillBtn: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, marginRight: 6, borderWidth: 1, borderColor: '#e2e8f0' },
  pillBloodActive: { backgroundColor: '#e11d48', borderColor: '#e11d48' },
  compBtn: { flex: 1, backgroundColor: '#fff', paddingVertical: 8, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  sliderCard: { backgroundColor: '#fff', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  sliderBox: { height: 30, justifyContent: 'center' },
  sliderBgTrack: { height: 6, backgroundColor: '#e2e8f0', borderRadius: 3, overflow: 'hidden' },
  sliderFillTrack: { height: 6, backgroundColor: '#00D2B8' },
  sliderThumb: { position: 'absolute', width: 22, height: 22, borderRadius: 11, backgroundColor: '#0F172A', borderWidth: 3, borderColor: '#A3E635', elevation: 4 },
  rangeHint: { fontSize: 10, color: '#64748b', fontWeight: '700' },
  mapToggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#A3E635', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  mapPreviewWrap: { height: 230, borderRadius: 16, overflow: 'hidden', borderWidth: 1.5, borderColor: '#00D2B8', marginBottom: 12 },
  hospCard: { backgroundColor: '#fff', padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 12 },
  cardLogo: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#00D2B8' },
  cardLogoPh: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  heroLogo: { width: 48, height: 48, borderRadius: 14, borderWidth: 1.5, borderColor: '#00D2B8' },
  heroLogoPh: { width: 48, height: 48, borderRadius: 14, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  verBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#00D2B8', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  miniStock: { backgroundColor: '#fff1f2', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#fecdd3' },
  verSummaryRow: { backgroundColor: '#f0fdfa', padding: 8, borderRadius: 10, marginTop: 8, borderWidth: 1, borderColor: '#ccfbf1' },
  smActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: '#A3E635', paddingVertical: 8, borderRadius: 10 },
  smActionTxt: { fontSize: 11, fontWeight: '900', color: '#0F172A' },
  hospDetailHero: { backgroundColor: '#0F172A', padding: 16, borderRadius: 20, borderWidth: 1.5, borderColor: '#00D2B8' },
  heroBtn: { flex: 1, flexDirection: 'row', gap: 6, backgroundColor: '#A3E635', paddingVertical: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  heroBtnTxt: { color: '#0F172A', fontWeight: '900', fontSize: 13 },
  crossBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0F172A', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: '#00D2B8' },
  secRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16, marginBottom: 8 },
  secHeading: { fontSize: 15, fontWeight: '900', color: '#0F172A' },
  stockChip: { backgroundColor: '#fff', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: '#fecdd3', minWidth: '47%' },
  bedBox: { width: '48%', backgroundColor: '#fff', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  docCard: { flexDirection: 'row', gap: 12, backgroundColor: '#fff', padding: 12, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  docPhoto: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: '#00D2B8' },
  docPhotoPh: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  liveDotBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  bookDocBtn: { backgroundColor: '#00D2B8', paddingVertical: 7, borderRadius: 10, alignItems: 'center', marginTop: 8 },
  unverNote: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#fef3c7', padding: 12, borderRadius: 14, marginTop: 14 },
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.7)', justifyContent: 'center', padding: 20 },
  bookCard: { backgroundColor: '#fff', borderRadius: 22, padding: 18 },
  input: { backgroundColor: '#f1f5f9', padding: 12, borderRadius: 12, marginBottom: 10, fontSize: 14 },
  navyBtn: { backgroundColor: '#0F172A', padding: 14, borderRadius: 14, alignItems: 'center', marginTop: 4 }
});