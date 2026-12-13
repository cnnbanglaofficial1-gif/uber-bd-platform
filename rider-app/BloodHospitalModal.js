import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet, Text, View, Modal, TouchableOpacity, TextInput, ScrollView,
  Image, ImageBackground, Alert, ActivityIndicator, Linking, PanResponder
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import LeafletMap from './LeafletMap';

const BLOOD_GROUPS = ['ALL', 'A+', 'A-', 'B+', 'B-', 'O+', 'O-', 'AB+', 'AB-'];
const COMPONENTS = [{ k: 'ALL', l: 'All' }, { k: 'WHOLE', l: 'Whole' }, { k: 'PLATELETS', l: 'Platelets' }, { k: 'PLASMA', l: 'Plasma' }];
const PRESET_RADII = [5, 15, 50, 100, 200];

function formatAgeText(dtStr, bn) {
  if (!dtStr) return bn ? 'এইমাত্র' : 'Just now';
  const mins = Math.max(0, Math.floor((Date.now() - new Date(dtStr).getTime()) / 60000));
  if (mins < 60) return bn ? `${mins} মিনিট আগে` : `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return bn ? `${hrs} ঘণ্টা আগে` : `${hrs}h ago`;
  return bn ? `${Math.floor(hrs / 24)} দিন আগে` : `${Math.floor(hrs / 24)}d ago`;
}

function SmoothRadiusSlider({ value, onChange, onDragStateChange, onRelease }) {
  const trackRef = useRef(null);
  const metrics = useRef({ pageX: 20, width: 280 });
  const latestVal = useRef(value);
  latestVal.current = value;

  const computeKmFromMoveX = (moveX) => {
    const rel = Math.max(0, Math.min(metrics.current.width, moveX - metrics.current.pageX));
    const pct = rel / Math.max(80, metrics.current.width);
    return Math.max(1, Math.min(200, Math.round(1 + pct * 199)));
  };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onStartShouldSetPanResponderCapture: () => true,
    onMoveShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponderCapture: () => true,
    onPanResponderTerminationRequest: () => false,
    onPanResponderGrant: (e, g) => {
      onDragStateChange && onDragStateChange(true);
      trackRef.current?.measure((x, y, w, h, px) => {
        if (w > 40) metrics.current = { pageX: px, width: w };
        const km = computeKmFromMoveX(g.x0 || e.nativeEvent.pageX);
        latestVal.current = km; onChange(km);
      });
    },
    onPanResponderMove: (e, g) => {
      const km = computeKmFromMoveX(g.moveX);
      if (km !== latestVal.current) { latestVal.current = km; onChange(km); }
    },
    onPanResponderRelease: () => {
      onDragStateChange && onDragStateChange(false);
      onRelease && onRelease(latestVal.current);
    },
    onPanResponderTerminate: () => {
      onDragStateChange && onDragStateChange(false);
      onRelease && onRelease(latestVal.current);
    }
  })).current;

  const pct = ((value - 1) / 199) * 100;
  return (
    <View ref={trackRef} style={styles.sliderBox} {...pan.panHandlers}>
      <View style={styles.sliderBgTrack} pointerEvents="none">
        <View style={[styles.sliderFillTrack, { width: `${pct}%` }]} />
      </View>
      <View style={[styles.sliderThumb, { left: `${Math.min(92, Math.max(0, pct - 3.5))}%` }]} pointerEvents="none" />
    </View>
  );
}

export default function BloodHospitalModal({
  visible, onClose, user, token, API, pickup, lang, onQuickParcelTo, onQuickAmbulanceTo
}) {
  const insets = useSafeAreaInsets();
  const bn = lang === 'bn';
  const [subTab, setSubTab] = useState('SEARCH');
  const [categories, setCategories] = useState([]);
  const [orgType, setOrgType] = useState('ALL');
  const [bloodGroup, setBloodGroup] = useState('ALL');
  const [component, setComponent] = useState('ALL');
  const [radiusKm, setRadiusKm] = useState(15);
  const [scrollLocked, setScrollLocked] = useState(false);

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
  const [photoPreview, setPhotoPreview] = useState(null);

  const [bookDoc, setBookDoc] = useState(null);
  const [patName, setPatName] = useState(user?.name || '');
  const [patPhone, setPatPhone] = useState(user?.phone || '');
  const [apptDate, setApptDate] = useState('Today');
  const [apptNotes, setApptNotes] = useState('');
  const locTimer = useRef(null);

  const fetchCategories = () => {
    axios.get(`${API}/api/public/healthcare-categories`).then((r) => setCategories(r.data.categories || [])).catch(() => {});
  };

  const fetchHospitals = async (overrideRad = null, overrideCenter = null) => {
    setLoading(true);
    const ctr = overrideCenter || searchCenter;
    try {
      const res = await axios.get(`${API}/api/public/blood-hospitals`, {
        params: { lat: ctr?.lat || 23.8103, lng: ctr?.lng || 90.4125, radius_km: overrideRad || radiusKm, org_type: orgType, blood_group: bloodGroup, component, q: query.trim() }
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
    fetchCategories();
    fetchHospitals();
    if (subTab === 'APPTS') fetchMyAppts();
  }, [visible, orgType, bloodGroup, component, subTab]);

  const submitAppointment = async () => {
    if (!token) return Alert.alert('Login Required', bn ? 'অ্যাপয়েন্টমেন্ট বুক করার জন্য লগইন করুন।' : 'Please login first.');
    if (!bookDoc || !selectedHosp || !patName.trim() || !patPhone.trim()) return Alert.alert('Required', bn ? 'রোগীর নাম ও মোবাইল দিন' : 'Enter patient name & mobile');
    setLoading(true);
    try {
      await axios.post(`${API}/api/appointments`, {
        hospital_id: selectedHosp.id, doctor_id: bookDoc.id,
        patient_name: patName.trim(), patient_phone: patPhone.trim(),
        appointment_date: apptDate.trim() || 'Today', notes: apptNotes.trim()
      }, { headers: { Authorization: `Bearer ${token}` } });
      setBookDoc(null); setApptNotes('');
      Alert.alert(bn ? 'বুকিং সম্পন্ন' : 'Booked!', bn ? 'ডাক্তার অ্যাপয়েন্টমেন্ট রিকোয়েস্ট পাঠানো হয়েছে!' : 'Appointment requested!');
      fetchMyAppts();
    } catch (err) {
      Alert.alert('Error', err.response?.data?.error || err.message || 'Booking failed');
    }
    setLoading(false);
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: 0, paddingBottom: Math.max(insets.bottom, 10) }]}>
        <View style={[styles.topHeader, { paddingTop: Math.max(insets.top + 6, 16) }]}>
          <TouchableOpacity onPress={() => { if (selectedHosp) setSelectedHosp(null); else onClose(); }}>
            <Ionicons name="arrow-back" size={26} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={{ color: '#fff', fontSize: 18, fontWeight: '900' }} numberOfLines={1}>{selectedHosp ? selectedHosp.name : (bn ? 'হেলথকেয়ার ও ব্লাড ফাইন্ডার' : 'Healthcare & Blood Finder')}</Text>
            <Text style={{ color: '#A3E635', fontSize: 11, fontWeight: '700' }}>Hospital • Caregiver • NGO • Foundation</Text>
          </View>
        </View>

        {!selectedHosp && (
          <View style={styles.tabBar}>
            <TouchableOpacity onPress={() => setSubTab('SEARCH')} style={[styles.subTab, subTab === 'SEARCH' && styles.subTabActive]}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Ionicons name="water" size={16} color="#e11d48" /><Text style={{ fontWeight: '800', color: subTab === 'SEARCH' ? '#0F172A' : '#64748b' }}>{bn ? 'খুঁজুন (ব্লাড ও সেবা)' : 'Explore Network'}</Text></View>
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
                {selectedHosp.logo_url ? <TouchableOpacity onPress={() => setPhotoPreview({ title: selectedHosp.name, uri: selectedHosp.logo_url })}><Image source={{ uri: selectedHosp.logo_url }} style={styles.heroLogo} /></TouchableOpacity>
                  : <View style={styles.heroLogoPh}><MaterialCommunityIcons name="hospital-building" size={24} color="#00D2B8" /></View>}
                <View style={{ flex: 1 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                    <Text style={{ fontSize: 18, fontWeight: '900', color: '#fff', flexShrink: 1 }}>{selectedHosp.name}</Text>
                    {selectedHosp.is_verified && <View style={styles.verBadge}><Ionicons name="checkmark-circle" size={12} color="#0F172A" /><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 10 }}>Verified</Text></View>}
                  </View>
                  <Text style={{ color: '#cbd5e1', fontSize: 12, marginTop: 2 }}>{selectedHosp.org_type || 'HOSPITAL'} • {selectedHosp.address} ({selectedHosp.distance_km} km)</Text>
                  {!!selectedHosp.website && (
                    <TouchableOpacity onPress={() => Linking.openURL(selectedHosp.website.startsWith('http') ? selectedHosp.website : `https://${selectedHosp.website}`)}>
                      <Text style={{ color: '#00D2B8', fontSize: 11, fontWeight: '800', marginTop: 2 }}>🌐 {selectedHosp.website}</Text>
                    </TouchableOpacity>
                  )}
                </View>
              </View>
              <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
                <TouchableOpacity style={styles.heroBtn} onPress={() => Linking.openURL(`tel:${selectedHosp.emergency_phone || selectedHosp.phone}`)}><Ionicons name="call" size={16} color="#0F172A" /><Text style={styles.heroBtnTxt}>{bn ? 'কল' : 'Call'}</Text></TouchableOpacity>
                <TouchableOpacity style={[styles.heroBtn, { backgroundColor: '#00D2B8' }]} onPress={() => Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${selectedHosp.lat},${selectedHosp.lng}`)}><Ionicons name="navigate" size={16} color="#0F172A" /><Text style={styles.heroBtnTxt}>{bn ? 'ম্যাপ' : 'Map'}</Text></TouchableOpacity>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
              <TouchableOpacity style={styles.crossBtn} onPress={() => { onClose(); onQuickParcelTo && onQuickParcelTo(selectedHosp); }}><MaterialCommunityIcons name="motorbike" size={18} color="#00D2B8" /><Text style={{ color: '#fff', fontWeight: '800', fontSize: 11, flex: 1 }}>{bn ? 'বাইক পার্সেলে রক্ত আনুন' : 'Book Bike Parcel'}</Text></TouchableOpacity>
              <TouchableOpacity style={[styles.crossBtn, { borderColor: '#fb7185' }]} onPress={() => { onClose(); onQuickAmbulanceTo && onQuickAmbulanceTo(selectedHosp); }}><MaterialCommunityIcons name="ambulance" size={18} color="#fb7185" /><Text style={{ color: '#fff', fontWeight: '800', fontSize: 11, flex: 1 }}>{bn ? 'রাইড / অ্যাম্বুলেন্স' : 'Book Ambulance'}</Text></TouchableOpacity>
            </View>
            <View style={styles.secRow}><Ionicons name="water" size={17} color="#e11d48" /><Text style={styles.secHeading}>{bn ? 'লাইভ ব্লাড স্টক' : 'Live Blood Stock'} ({formatAgeText(selectedHosp.last_stock_update, bn)})</Text></View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {(selectedHosp.stocks || []).map((st) => (
                <View key={st.id} style={styles.stockChip}><Text style={{ fontSize: 15, fontWeight: '900', color: '#e11d48' }}>{st.blood_group} ({st.component}): {st.bags} {bn ? 'ব্যাগ' : 'Bags'}</Text><Text style={{ fontSize: 10, fontWeight: '700', color: '#0F172A' }}>{formatAgeText(st.collected_at, bn)}</Text></View>
              ))}
              {(!selectedHosp.stocks || selectedHosp.stocks.length === 0) && <Text style={{ color: '#64748b' }}>No blood bags in stock</Text>}
            </View>

            {selectedHosp.voluntary_donors?.length > 0 && (
              <>
                <View style={styles.secRow}><Ionicons name="people" size={17} color="#00D2B8" /><Text style={styles.secHeading}>{bn ? 'স্বেচ্ছাসেবী রক্তদাতা তালিকা (ফ্রি)' : 'Voluntary Blood Donors (Free)'}</Text></View>
                {selectedHosp.voluntary_donors.map((dn) => (
                  <View key={dn.id} style={styles.docCard}>
                    <TouchableOpacity onPress={() => dn.photo_url && setPhotoPreview({ title: dn.name, uri: dn.photo_url })}>
                      {dn.photo_url ? <Image source={{ uri: dn.photo_url }} style={styles.docPhoto} /> : <View style={styles.docPhotoPh}><Text style={{ color: '#fb7185', fontWeight: '900' }}>{dn.blood_group}</Text></View>}
                    </TouchableOpacity>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontSize: 15, fontWeight: '900', color: '#0F172A' }}>{dn.name} <Text style={{ color: '#e11d48' }}>({dn.blood_group})</Text></Text>
                      <Text style={{ fontSize: 12, color: '#64748b' }}>{dn.location || selectedHosp.address}</Text>
                    </View>
                    <TouchableOpacity style={styles.callCircle} onPress={() => Linking.openURL(`tel:${dn.phone}`)}><Ionicons name="call" size={18} color="#0F172A" /></TouchableOpacity>
                  </View>
                ))}
              </>
            )}

            {selectedHosp.is_verified ? (
              <>
                {(selectedHosp.org_type === 'HOSPITAL' || !selectedHosp.org_type) && (
                  <>
                    <View style={styles.secRow}><MaterialCommunityIcons name="bed" size={18} color="#0F172A" /><Text style={styles.secHeading}>{bn ? 'লাইভ শয্যা, ICU, NICU ও স্টাফ' : 'Live Beds, ICU, NICU & Staff'}</Text></View>
                    <View style={{ flexDirection: 'row', gap: 8, marginBottom: 8 }}>
                      <View style={styles.staffPill}><MaterialCommunityIcons name="account-heart" size={16} color="#00D2B8" /><Text style={styles.staffPillTxt}>Nurses: {selectedHosp.nurse_count || 0}</Text></View>
                      <View style={styles.staffPill}><Ionicons name="people" size={16} color="#A3E635" /><Text style={styles.staffPillTxt}>Staff: {selectedHosp.staff_count || 0}</Text></View>
                    </View>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                      {[{ l: 'General Beds', a: selectedHosp.avail_beds, t: selectedHosp.total_beds, c: '#00D2B8', ic: 'bed' }, { l: 'ICU Beds', a: selectedHosp.avail_icu, t: selectedHosp.total_icu, c: '#e11d48', ic: 'heart-pulse' }, { l: 'NICU Beds', a: selectedHosp.avail_nicu, t: selectedHosp.total_nicu, c: '#0284c7', ic: 'baby-carriage' }, { l: 'CCU Beds', a: selectedHosp.avail_ccu, t: selectedHosp.total_ccu, c: '#d97706', ic: 'heart-pulse' }].map((b) => {
                        const tot = Math.max(1, Number(b.t || 1)), pct = Math.min(100, Math.round((Number(b.a || 0) / tot) * 100));
                        return (
                          <View key={b.l} style={styles.premBedBox}>
                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}><Text style={{ fontSize: 11, fontWeight: '900', color: b.c }}>{b.l}</Text><MaterialCommunityIcons name={b.ic} size={16} color={b.c} /></View>
                            <Text style={{ fontSize: 22, fontWeight: '900', color: '#fff', marginVertical: 2 }}>{b.a || 0} <Text style={{ fontSize: 12, color: '#94a3b8' }}>/ {b.t || 0}</Text></Text>
                            <View style={styles.bedBar}><View style={[styles.bedFill, { width: `${pct}%`, backgroundColor: b.c }]} /></View>
                          </View>
                        );
                      })}
                    </View>
                  </>
                )}

                {selectedHosp.medical_tests?.length > 0 && (
                  <>
                    <View style={styles.secRow}><MaterialCommunityIcons name="flask" size={18} color="#0284c7" /><Text style={styles.secHeading}>{bn ? 'মেডিকেল টেস্ট ও ডায়াগনস্টিক ফি' : 'Medical Tests & Diagnostics'}</Text></View>
                    {selectedHosp.medical_tests.map((mt, idx) => (
                      <View key={idx} style={styles.priceRowCard}>
                        <View style={styles.testIconBox}><MaterialCommunityIcons name={mt.icon === 'MRI' ? 'brain' : mt.icon === 'ECG' ? 'heart-pulse' : 'test-tube'} size={20} color="#00D2B8" /></View>
                        <Text style={{ flex: 1, fontWeight: '800', fontSize: 14, color: '#0F172A' }}>{mt.name}</Text>
                        <View style={{ alignItems: 'flex-end' }}><Text style={{ fontWeight: '900', fontSize: 15, color: '#059669' }}>৳{mt.discount_price || mt.price}</Text>{mt.discount_price && mt.discount_price < mt.price && <Text style={{ fontSize: 11, color: '#94a3b8', textDecorationLine: 'line-through' }}>৳{mt.price}</Text>}</View>
                      </View>
                    ))}
                  </>
                )}

                {selectedHosp.operation_costs?.length > 0 && (
                  <>
                    <View style={styles.secRow}><MaterialCommunityIcons name="medical-bag" size={18} color="#e11d48" /><Text style={styles.secHeading}>{bn ? 'অপারেশন ও সার্জারি প্যাকেজ' : 'Operation & Surgery Costs'}</Text></View>
                    {selectedHosp.operation_costs.map((op, idx) => (
                      <View key={idx} style={styles.priceRowCard}>
                        <Text style={{ flex: 1, fontWeight: '800', fontSize: 14, color: '#0F172A' }}>{op.name}</Text>
                        <View style={{ alignItems: 'flex-end' }}><Text style={{ fontWeight: '900', fontSize: 15, color: '#e11d48' }}>৳{op.discount_price || op.price}</Text>{op.discount_price && op.discount_price < op.price && <Text style={{ fontSize: 11, color: '#94a3b8', textDecorationLine: 'line-through' }}>৳{op.price}</Text>}</View>
                      </View>
                    ))}
                  </>
                )}

                {selectedHosp.caregiver_packages?.length > 0 && (
                  <>
                    <View style={styles.secRow}><MaterialCommunityIcons name="hand-heart" size={18} color="#059669" /><Text style={styles.secHeading}>{bn ? 'কেয়ারগিভার, ফিজিও, ওল্ড এজ হোম ও অক্সিজেন ভাড়া' : 'Caregiver, Physio, Old Age & Equipment'}</Text></View>
                    {selectedHosp.caregiver_packages.map((cg, idx) => (
                      <View key={idx} style={styles.priceRowCard}>
                        <View style={{ flex: 1 }}><Text style={{ fontSize: 10, fontWeight: '900', color: '#00D2B8', backgroundColor: '#0F172A', alignSelf: 'flex-start', paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 }}>{cg.type}</Text><Text style={{ fontWeight: '900', fontSize: 14, color: '#0F172A', marginTop: 3 }}>{cg.title}</Text><Text style={{ fontSize: 11, color: '#64748b' }}>{cg.duration} {cg.desc ? `• ${cg.desc}` : ''}</Text></View>
                        <TouchableOpacity style={styles.callTagBtn} onPress={() => Linking.openURL(`tel:${selectedHosp.emergency_phone || selectedHosp.phone}`)}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 13 }}>৳{cg.price} • Call</Text></TouchableOpacity>
                      </View>
                    ))}
                  </>
                )}

                {selectedHosp.ngo_projects?.length > 0 && (
                  <>
                    <View style={styles.secRow}><Ionicons name="heart" size={18} color="#f59e0b" /><Text style={styles.secHeading}>{bn ? 'ডোনেশন ও সমাজসেবা প্রজেক্ট' : 'Donation Packages & Projects'}</Text></View>
                    {selectedHosp.ngo_projects.map((ng, idx) => (
                      <View key={idx} style={styles.priceRowCard}>
                        <View style={{ flex: 1 }}><Text style={{ fontWeight: '900', fontSize: 14, color: '#0F172A' }}>{ng.title}</Text><Text style={{ fontSize: 11, color: '#64748b' }}>{ng.tag} {ng.desc ? `• ${ng.desc}` : ''}</Text></View>
                        <TouchableOpacity style={[styles.callTagBtn, { backgroundColor: '#f59e0b' }]} onPress={() => Linking.openURL(`tel:${selectedHosp.phone}`)}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>৳{ng.amount || 0} • Donate</Text></TouchableOpacity>
                      </View>
                    ))}
                  </>
                )}

                {selectedHosp.doctors?.length > 0 && (
                  <>
                    <View style={styles.secRow}><MaterialCommunityIcons name="doctor" size={18} color="#00D2B8" /><Text style={styles.secHeading}>{bn ? 'ডাক্তার তালিকা ও অ্যাপয়েন্টমেন্ট' : 'Doctors & Live Availability'}</Text></View>
                    {selectedHosp.doctors.map((doc) => (
                      <View key={doc.id} style={styles.docCard}>
                        <TouchableOpacity onPress={() => doc.photo_url && setPhotoPreview({ title: doc.name, uri: doc.photo_url })}>
                          {doc.photo_url ? <Image source={{ uri: doc.photo_url }} style={styles.docPhoto} /> : <View style={styles.docPhotoPh}><Ionicons name="person" size={24} color="#00D2B8" /></View>}
                        </TouchableOpacity>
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
                )}
              </>
            ) : (
              <View style={styles.unverNote}><Ionicons name="information-circle" size={18} color="#d97706" /><Text style={{ fontSize: 12, color: '#92400e', flex: 1 }}>{bn ? 'Unverified প্রোফাইল — শুধু ব্লাড স্টক ও ফ্রি রক্তদাতা তালিকা দেখানো হচ্ছে।' : 'Unverified — only Blood Stock & Free Donors shown.'}</Text></View>
            )}
          </ScrollView>
        ) : subTab === 'APPTS' ? (
          <ScrollView style={{ flex: 1, padding: 16 }}>
            {myAppts.map((ap) => <View key={ap.id} style={styles.hospCard}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontWeight: '900', fontSize: 15 }}>{ap.doctor_name || 'Doctor'}</Text><Text style={{ fontWeight: '900', color: '#059669' }}>{ap.status}</Text></View><Text style={{ fontSize: 12, color: '#0284c7' }}>{ap.hospital_name} • {ap.appointment_date}</Text></View>)}
            {myAppts.length === 0 && <Text style={{ color: '#64748b', textAlign: 'center', marginTop: 40 }}>{bn ? 'কোনো অ্যাপয়েন্টমেন্ট নেই' : 'No appointments booked.'}</Text>}
          </ScrollView>
        ) : (
          <ScrollView style={{ flex: 1, padding: 14 }} scrollEnabled={!scrollLocked} keyboardShouldPersistTaps="handled">
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
              <TouchableOpacity activeOpacity={0.85} style={[styles.catBannerCard, { backgroundColor: '#0F172A', borderColor: orgType === 'ALL' ? '#A3E635' : '#334155' }]} onPress={() => setOrgType('ALL')}>
                <Text style={{ color: '#A3E635', fontWeight: '900', fontSize: 13 }}>সব ক্যাটাগরি</Text>
                <Text style={{ color: '#cbd5e1', fontSize: 10 }}>All Network</Text>
              </TouchableOpacity>
              {categories.map((c) => (
                <TouchableOpacity key={c.key} activeOpacity={0.85} onPress={() => setOrgType(c.key)} style={[styles.catBannerWrap, orgType === c.key && { borderColor: '#00D2B8', borderWidth: 2.5 }]}>
                  <ImageBackground source={c.bg_image ? { uri: c.bg_image } : undefined} style={styles.catBannerImg} imageStyle={{ borderRadius: 14 }}>
                    <View style={styles.catOverlay}>
                      <Text style={{ color: '#fff', fontWeight: '900', fontSize: 12 }} numberOfLines={1}>{c.title}</Text>
                      <Text style={{ color: '#A3E635', fontSize: 9, fontWeight: '700' }} numberOfLines={1}>{c.subtitle || c.key}</Text>
                    </View>
                  </ImageBackground>
                </TouchableOpacity>
              ))}
            </ScrollView>

            <View style={styles.locCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, flex: 1 }}><Ionicons name="location" size={16} color="#00D2B8" /><Text style={{ fontSize: 12, fontWeight: '800', color: '#0F172A', flex: 1 }} numberOfLines={1}>{centerLabel}</Text></View>
                <TouchableOpacity style={styles.gpsResetBtn} onPress={() => { const g = pickup || { lat: 23.8103, lng: 90.4125 }; setSearchCenter(g); setCenterLabel('Current GPS'); setLocQuery(''); setLocResults([]); fetchHospitals(radiusKm, g); }}><Ionicons name="locate" size={14} color="#0F172A" /><Text style={{ fontSize: 11, fontWeight: '900' }}>GPS</Text></TouchableOpacity>
              </View>
              <TextInput style={styles.locInput} placeholder={bn ? 'এলাকার নাম লিখে লোকেশন সেট করুন...' : 'Set search location (e.g. Mirpur)...'} value={locQuery} onChangeText={searchCenterPlaces} />
              {locResults.slice(0, 4).map((p, i) => <TouchableOpacity key={i} style={styles.locDropRow} onPress={() => { const nc = { lat: p.lat, lng: p.lng }; setSearchCenter(nc); setCenterLabel(p.name); setLocQuery(p.name); setLocResults([]); fetchHospitals(radiusKm, nc); }}><Ionicons name="pin" size={15} color="#00D2B8" /><View style={{ flex: 1 }}><Text style={{ fontSize: 13, fontWeight: '800' }}>{p.name}</Text><Text style={{ fontSize: 10, color: '#64748b' }} numberOfLines={1}>{p.subtitle}</Text></View></TouchableOpacity>)}
            </View>

            <View style={styles.searchRow}><Ionicons name="search" size={18} color="#64748b" /><TextInput style={{ flex: 1, fontSize: 14 }} placeholder={bn ? 'প্রতিষ্ঠানের নাম খুঁজুন...' : 'Filter by name...'} value={query} onChangeText={setQuery} onSubmitEditing={() => fetchHospitals()} /><TouchableOpacity style={styles.goSearchBtn} onPress={() => fetchHospitals()}><Text style={{ color: '#0F172A', fontWeight: '900', fontSize: 12 }}>Find</Text></TouchableOpacity></View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>{BLOOD_GROUPS.map((g) => <TouchableOpacity key={g} onPress={() => setBloodGroup(g)} style={[styles.pillBtn, bloodGroup === g && styles.pillBloodActive]}><Text style={{ fontWeight: '900', fontSize: 12, color: bloodGroup === g ? '#fff' : '#0F172A' }}>{g}</Text></TouchableOpacity>)}</ScrollView>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 10 }}>{COMPONENTS.map((c) => <TouchableOpacity key={c.k} onPress={() => setComponent(c.k)} style={[styles.compBtn, component === c.k && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 11, fontWeight: '800', color: component === c.k ? '#00D2B8' : '#475569' }}>{c.l}</Text></TouchableOpacity>)}</View>

            <View style={styles.sliderCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><MaterialCommunityIcons name="radar" size={17} color="#00D2B8" /><Text style={{ fontSize: 13, fontWeight: '900', color: '#0F172A' }}>{bn ? `কাস্টম রেডিয়াস: ${radiusKm} কিমি` : `Radius: ${radiusKm} km`}</Text></View>
                <TouchableOpacity style={styles.mapToggleBtn} onPress={() => setShowMap(!showMap)}><Ionicons name={showMap ? 'list' : 'map'} size={14} color="#0F172A" /><Text style={{ fontSize: 11, fontWeight: '900' }}>{showMap ? 'List' : 'Live Map'}</Text></TouchableOpacity>
              </View>
              <SmoothRadiusSlider value={radiusKm} onChange={setRadiusKm} onDragStateChange={setScrollLocked} onRelease={(km) => fetchHospitals(km)} />
              <View style={{ flexDirection: 'row', gap: 5, marginTop: 6 }}>
                {PRESET_RADII.map((pr) => <TouchableOpacity key={pr} onPress={() => { setRadiusKm(pr); fetchHospitals(pr); }} style={[styles.presetKmChip, radiusKm === pr && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 10, fontWeight: '900', color: radiusKm === pr ? '#A3E635' : '#475569' }}>{pr}km</Text></TouchableOpacity>)}
              </View>
            </View>

            {showMap && <View style={styles.mapPreviewWrap}><LeafletMap pickup={searchCenter} nearbyDrivers={hospitals.map((h) => ({ id: h.id, lat: h.lat, lng: h.lng, vehicle_type: h.is_verified ? 'AMB_ICU' : 'AMB_NON_AC' }))} /></View>}
            {loading && <ActivityIndicator color="#00D2B8" style={{ marginVertical: 14 }} />}

            {hospitals.map((h) => (
              <TouchableOpacity key={h.id} activeOpacity={0.9} style={[styles.hospCard, h.is_verified && { borderColor: '#00D2B8', borderWidth: 1.5 }]} onPress={() => setSelectedHosp(h)}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                  {h.logo_url ? <Image source={{ uri: h.logo_url }} style={styles.cardLogo} /> : <View style={styles.cardLogoPh}><MaterialCommunityIcons name="hospital-building" size={20} color="#00D2B8" /></View>}
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <Text style={{ fontSize: 15, fontWeight: '900', color: '#0F172A', flex: 1 }} numberOfLines={1}>{h.name}</Text>
                      {h.is_verified && <View style={styles.verBadge}><Ionicons name="checkmark-circle" size={12} color="#0F172A" /><Text style={{ fontSize: 10, fontWeight: '900', color: '#0F172A' }}>Verified</Text></View>}
                    </View>
                    <Text style={{ fontSize: 11, color: '#0284c7', fontWeight: '800' }}>{h.org_type || 'HOSPITAL'} • <Text style={{ color: '#059669' }}>{h.distance_km} km</Text></Text>
                    <Text style={{ fontSize: 11, color: '#64748b' }} numberOfLines={1}>{h.address}</Text>
                  </View>
                </View>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
                  {(h.stocks || []).slice(0, 6).map((s) => <View key={s.id} style={styles.miniStock}><Text style={{ fontSize: 10, fontWeight: '900', color: '#e11d48' }}>{s.blood_group} ({s.component}): {s.bags} Bags</Text></View>)}
                  {h.voluntary_donors?.length > 0 && <View style={[styles.miniStock, { backgroundColor: '#f0fdfa', borderColor: '#00D2B8' }]}><Text style={{ fontSize: 10, fontWeight: '900', color: '#0F172A' }}>{h.voluntary_donors.length} Free Donors</Text></View>}
                </View>
                <View style={{ flexDirection: 'row', gap: 6, marginTop: 10 }}>
                  <TouchableOpacity style={styles.smActionBtn} onPress={() => Linking.openURL(`tel:${h.emergency_phone || h.phone}`)}><Ionicons name="call" size={14} color="#0F172A" /><Text style={styles.smActionTxt}>Call</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.smActionBtn, { backgroundColor: '#f1f5f9' }]} onPress={() => { onClose(); onQuickParcelTo && onQuickParcelTo(h); }}><MaterialCommunityIcons name="motorbike" size={14} color="#0F172A" /><Text style={styles.smActionTxt}>Bike Parcel</Text></TouchableOpacity>
                  <TouchableOpacity style={[styles.smActionBtn, { backgroundColor: '#0F172A' }]} onPress={() => setSelectedHosp(h)}><Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 11 }}>Details →</Text></TouchableOpacity>
                </View>
              </TouchableOpacity>
            ))}
            <View style={{ height: 30 }} />
          </ScrollView>
        )}

        <Modal visible={!!photoPreview} transparent animationType="fade" onRequestClose={() => setPhotoPreview(null)}>
          <TouchableOpacity activeOpacity={1} style={styles.modalBg} onPress={() => setPhotoPreview(null)}>
            <View style={[styles.bookCard, { backgroundColor: '#0F172A', alignItems: 'center' }]}>
              <Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 15, marginBottom: 10 }}>{photoPreview?.title}</Text>
              {!!photoPreview?.uri && <Image source={{ uri: photoPreview.uri }} style={{ width: '100%', height: 320, borderRadius: 16 }} resizeMode="contain" />}
            </View>
          </TouchableOpacity>
        </Modal>

        <Modal visible={!!bookDoc} transparent animationType="slide" onRequestClose={() => setBookDoc(null)}>
          <View style={styles.modalBg}><View style={styles.bookCard}>
            <Text style={{ fontSize: 18, fontWeight: '900', color: '#0F172A' }}>{bn ? 'ডাক্তার অ্যাপয়েন্টমেন্ট' : 'Book Appointment'}</Text>
            <Text style={{ fontSize: 13, color: '#0284c7', fontWeight: '700', marginBottom: 12 }}>{bookDoc?.name} • Fee: ৳{bookDoc?.fee}</Text>
            <TextInput style={styles.input} placeholder="Patient Name *" value={patName} onChangeText={setPatName} />
            <TextInput style={styles.input} placeholder="Mobile Number *" keyboardType="phone-pad" value={patPhone} onChangeText={setPatPhone} />
            <TextInput style={styles.input} placeholder="Date (e.g. Today)" value={apptDate} onChangeText={setApptDate} />
            <TextInput style={styles.input} placeholder="Notes (Optional)" value={apptNotes} onChangeText={setApptNotes} />
            <TouchableOpacity style={styles.navyBtn} onPress={submitAppointment} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={{ color: '#00D2B8', fontWeight: '900' }}>Confirm Booking</Text>}</TouchableOpacity>
            <TouchableOpacity style={{ padding: 10, alignItems: 'center' }} onPress={() => setBookDoc(null)}><Text style={{ fontWeight: '700', color: '#64748b' }}>Cancel</Text></TouchableOpacity>
          </View></View>
        </Modal>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f8fafc' }, topHeader: { backgroundColor: '#0F172A', paddingHorizontal: 16, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: 12 },
  tabBar: { flexDirection: 'row', backgroundColor: '#fff', borderBottomWidth: 1, borderColor: '#e2e8f0' }, subTab: { flex: 1, paddingVertical: 12, alignItems: 'center' }, subTabActive: { borderBottomWidth: 3, borderColor: '#00D2B8' },
  catBannerCard: { width: 112, height: 68, borderRadius: 16, padding: 10, justifyContent: 'center', marginRight: 8, borderWidth: 2 },
  catBannerWrap: { width: 152, height: 68, borderRadius: 16, marginRight: 8, overflow: 'hidden', borderWidth: 1.5, borderColor: '#cbd5e1' },
  catBannerImg: { width: '100%', height: '100%', backgroundColor: '#1e293b' },
  catOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.68)', padding: 10, justifyContent: 'flex-end' },
  locCard: { backgroundColor: '#fff', padding: 10, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 8 },
  locInput: { backgroundColor: '#f1f5f9', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10, fontSize: 13 },
  gpsResetBtn: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#A3E635', paddingHorizontal: 9, paddingVertical: 4, borderRadius: 8 },
  locDropRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  searchRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: '#fff', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  goSearchBtn: { backgroundColor: '#00D2B8', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 10 },
  pillBtn: { backgroundColor: '#fff', paddingHorizontal: 14, paddingVertical: 8, borderRadius: 16, marginRight: 6, borderWidth: 1, borderColor: '#e2e8f0' }, pillBloodActive: { backgroundColor: '#e11d48', borderColor: '#e11d48' },
  compBtn: { flex: 1, backgroundColor: '#fff', paddingVertical: 8, borderRadius: 10, alignItems: 'center', borderWidth: 1, borderColor: '#e2e8f0' },
  sliderCard: { backgroundColor: '#fff', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  sliderBox: { height: 34, justifyContent: 'center' }, sliderBgTrack: { height: 7, backgroundColor: '#e2e8f0', borderRadius: 4, overflow: 'hidden' },
  sliderFillTrack: { height: 7, backgroundColor: '#00D2B8' }, sliderThumb: { position: 'absolute', width: 24, height: 24, borderRadius: 12, backgroundColor: '#0F172A', borderWidth: 3, borderColor: '#A3E635', elevation: 4 },
  presetKmChip: { flex: 1, backgroundColor: '#f1f5f9', paddingVertical: 5, borderRadius: 8, alignItems: 'center' },
  mapToggleBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#A3E635', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10 },
  mapPreviewWrap: { height: 230, borderRadius: 16, overflow: 'hidden', borderWidth: 1.5, borderColor: '#00D2B8', marginBottom: 12 },
  hospCard: { backgroundColor: '#fff', padding: 14, borderRadius: 18, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 12 },
  cardLogo: { width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: '#00D2B8' }, cardLogoPh: { width: 44, height: 44, borderRadius: 12, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  heroLogo: { width: 52, height: 52, borderRadius: 14, borderWidth: 1.5, borderColor: '#00D2B8' }, heroLogoPh: { width: 52, height: 52, borderRadius: 14, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  verBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: '#00D2B8', paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 },
  miniStock: { backgroundColor: '#fff1f2', paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#fecdd3' },
  smActionBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, backgroundColor: '#A3E635', paddingVertical: 8, borderRadius: 10 }, smActionTxt: { fontSize: 11, fontWeight: '900', color: '#0F172A' },
  hospDetailHero: { backgroundColor: '#0F172A', padding: 16, borderRadius: 20, borderWidth: 1.5, borderColor: '#00D2B8' },
  heroBtn: { flex: 1, flexDirection: 'row', gap: 6, backgroundColor: '#A3E635', paddingVertical: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center' }, heroBtnTxt: { color: '#0F172A', fontWeight: '900', fontSize: 13 },
  crossBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0F172A', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: '#00D2B8' },
  secRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 16, marginBottom: 8 }, secHeading: { fontSize: 15, fontWeight: '900', color: '#0F172A' },
  stockChip: { backgroundColor: '#fff', padding: 10, borderRadius: 12, borderWidth: 1, borderColor: '#fecdd3', minWidth: '47%' },
  staffPill: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: '#0F172A', padding: 10, borderRadius: 12 }, staffPillTxt: { color: '#fff', fontWeight: '800', fontSize: 12 },
  premBedBox: { width: '48%', backgroundColor: '#0F172A', padding: 12, borderRadius: 16, borderWidth: 1, borderColor: '#334155' },
  bedBar: { height: 5, backgroundColor: '#1e293b', borderRadius: 3, overflow: 'hidden', marginTop: 4 }, bedFill: { height: 5 },
  priceRowCard: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#fff', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 8 },
  testIconBox: { width: 38, height: 38, borderRadius: 10, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  callTagBtn: { backgroundColor: '#A3E635', paddingHorizontal: 12, paddingVertical: 8, borderRadius: 10 },
  callCircle: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#A3E635', alignItems: 'center', justifyContent: 'center' },
  docCard: { flexDirection: 'row', gap: 12, alignItems: 'center', backgroundColor: '#fff', padding: 12, borderRadius: 16, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 10 },
  docPhoto: { width: 58, height: 58, borderRadius: 29, borderWidth: 2, borderColor: '#00D2B8' }, docPhotoPh: { width: 58, height: 58, borderRadius: 29, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' },
  liveDotBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 10 }, bookDocBtn: { backgroundColor: '#00D2B8', paddingVertical: 7, borderRadius: 10, alignItems: 'center', marginTop: 8 },
  unverNote: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: '#fef3c7', padding: 12, borderRadius: 14, marginTop: 14 },
  modalBg: { flex: 1, backgroundColor: 'rgba(15,23,42,0.75)', justifyContent: 'center', padding: 20 }, bookCard: { backgroundColor: '#fff', borderRadius: 22, padding: 18 },
  input: { backgroundColor: '#f1f5f9', padding: 12, borderRadius: 12, marginBottom: 10, fontSize: 14 }, navyBtn: { backgroundColor: '#0F172A', padding: 14, borderRadius: 14, alignItems: 'center', marginTop: 4 }
});