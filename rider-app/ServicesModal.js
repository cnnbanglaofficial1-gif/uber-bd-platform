import React, { useState, useEffect } from 'react';
import {
  StyleSheet, Text, View, Modal, TouchableOpacity, TextInput,
  ScrollView, Switch, Alert, ActivityIndicator, KeyboardAvoidingView, Platform
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import { STRINGS } from './i18n';

const GOODS_CHIPS = ['House Shifting', 'Furniture', 'Electronics', 'Commercial Goods', 'Sand / Stone (Dump)'];
const RENT_TRUCK_CATS = [
  'Mini Pickup 7ft (1T Open)', 'Mini Covered 7ft (1T)', 'Medium Pickup 9-12ft (2T)',
  'Covered Van 12-16ft (5T)', 'Heavy Covered 16-23ft (10T)', 'Open Truck 14-16ft (5T)',
  'Heavy Open 18-23ft (15T)', 'Freezer / Refrigerated Van', 'Dump / Drum Truck'
];

export default function ServicesModal({
  visible, mode, onClose, user, token, API, pickup, pickupAddress, lang, pubSettings = {},
  onStartRentalBook, onStartParcelBook, onStartAmbulanceBook, onStartTruckBook
}) {
  const insets = useSafeAreaInsets();
  const t = STRINGS[lang || 'en'], bn = lang === 'bn';
  const [loading, setLoading] = useState(false);
  const [hours, setHours] = useState(1);

  const [parcelDir, setParcelDir] = useState('SENDING');
  const [recName, setRecName] = useState(''); const [recPhone, setRecPhone] = useState('');
  const [recBuilding, setRecBuilding] = useState(''); const [dropOpt, setDropOpt] = useState('Meet at curb');
  const [parcelInstr, setParcelInstr] = useState(''); const [usePin, setUsePin] = useState(false);

  const [mVeh, setMVeh] = useState('Sedan Car (Go)'); const [mBrand, setMBrand] = useState('');
  const [mPurpose, setMPurpose] = useState('Personal'); const [mDate, setMDate] = useState('');
  const [mTime, setMTime] = useState('09:00 AM'); const [mDur, setMDur] = useState('30 Days / 1 Month');
  const [mFuel, setMFuel] = useState('Without Fuel'); const [mBudget, setMBudget] = useState('');
  const [mPhone, setMPhone] = useState(user?.phone || ''); const [mEmail, setMEmail] = useState(user?.email || '');
  const [mLoc, setMLoc] = useState(pickupAddress || ''); const [mNotes, setMNotes] = useState('');
  const [myRentals, setMyRentals] = useState([]);

  const [ambAddons, setAmbAddons] = useState([]);
  const [ambHospital, setAmbHospital] = useState(null);
  const [ambBidding, setAmbBidding] = useState(false);
  const [partnerHospitals, setPartnerHospitals] = useState([]);

  const [trkTab, setTrkTab] = useState('BOOK');
  const [goodsType, setGoodsType] = useState('House Shifting');
  const [helpersCount, setHelpersCount] = useState(0);
  const [pickupFloor, setPickupFloor] = useState('0');
  const [dropFloor, setDropFloor] = useState('0');
  const [elevatorAvail, setElevatorAvail] = useState(true);
  const [trkBidding, setTrkBidding] = useState(false);

  const [rentTruckType, setRentTruckType] = useState(RENT_TRUCK_CATS[0]);
  const [rentUnit, setRentUnit] = useState('Days');
  const [rentQty, setRentQty] = useState('7');
  const [rentDate, setRentDate] = useState('');
  const [rentLoc, setRentLoc] = useState(pickupAddress || '');
  const [rentPhone, setRentPhone] = useState(user?.phone || '');
  const [rentEmail, setRentEmail] = useState(user?.email || '');
  const [rentBudget, setRentBudget] = useState('');
  const [rentNotes, setRentNotes] = useState('');

  const ambRates = pubSettings.ambulance_addon_rates || {};
  const AMB_ADDONS = [
    { id: 'Extra Wheelchair', label: 'Extra Wheelchair', icon: 'wheelchair', loc: ambRates.wheelchair?.local ?? 300, ic: ambRates.wheelchair?.intercity ?? 500 },
    { id: 'Oxygen Cylinder', label: 'Oxygen Cylinder', icon: 'gas-cylinder', loc: ambRates.oxygen?.local ?? 600, ic: ambRates.oxygen?.intercity ?? 1200 },
    { id: 'Onboard Paramedic/Nurse', label: 'Onboard Paramedic / Nurse', icon: 'medical-bag', loc: ambRates.nurse?.local ?? 1200, ic: ambRates.nurse?.intercity ?? 2200 },
    { id: 'Onboard Doctor', label: 'Onboard Doctor (Critical Care)', icon: 'doctor', loc: ambRates.doctor?.local ?? 3000, ic: ambRates.doctor?.intercity ?? 5000 }
  ];

  const laborRates = pubSettings.truck_labor_rates || {};
  const baseLaborRate = Number(laborRates.base_per_labor ?? 700);
  const stairRate = Number(laborRates.stair_surcharge_per_floor_per_labor ?? 100);
  const totalFloors = elevatorAvail ? 0 : (Math.max(0, Number(pickupFloor || 0)) + Math.max(0, Number(dropFloor || 0)));
  const liveLaborTotal = helpersCount > 0 ? (helpersCount * baseLaborRate) + (helpersCount * totalFloors * stairRate) : 0;

  const loadMyRentals = () => {
    if (!token) return;
    axios.get(`${API}/api/monthly-rentals/my`, { headers: { Authorization: `Bearer ${token}` } }).then((r) => setMyRentals(r.data.rentals || [])).catch(() => {});
  };
  const loadPartnerHospitals = () => {
    axios.get(`${API}/api/public/blood-hospitals`, { params: { lat: pickup?.lat || 23.8103, lng: pickup?.lng || 90.4125, radius_km: 50 } })
      .then((r) => setPartnerHospitals((r.data.hospitals || []).filter((h) => h.is_verified && (h.org_type || 'HOSPITAL') === 'HOSPITAL').slice(0, 8))).catch(() => {});
  };

  useEffect(() => {
    if (!visible) return;
    if (user) {
      if (!mPhone) setMPhone(user.phone || ''); if (!mEmail) setMEmail(user.email || '');
      if (!rentPhone) setRentPhone(user.phone || ''); if (!rentEmail) setRentEmail(user.email || '');
    }
    if (!mLoc && pickupAddress) setMLoc(pickupAddress);
    if (!rentLoc && pickupAddress) setRentLoc(pickupAddress);
    if (mode === 'MONTHLY' || mode === 'TRUCK') loadMyRentals();
    if (mode === 'AMBULANCE') loadPartnerHospitals();
  }, [visible, mode, user?.id]);

  const submitMonthly = async () => {
    if (!mBrand || !mDate || !mBudget || !mPhone) return Alert.alert('Required', bn ? 'গাড়ির ব্র্যান্ড, তারিখ, ভাড়া ও মোবাইল দিন' : 'Fill details & phone');
    setLoading(true);
    try {
      await axios.post(`${API}/api/monthly-rentals`, {
        vehicle_type: mVeh, brand_model: mBrand, purpose: mPurpose, start_date: mDate, start_time: mTime,
        duration_text: mDur, fuel_option: mFuel, offered_budget: Number(mBudget), phone: mPhone, email: mEmail, location: mLoc, notes: mNotes
      }, { headers: { Authorization: `Bearer ${token}` } });
      setMBrand(''); setMBudget(''); setMNotes(''); loadMyRentals();
      Alert.alert('Submitted', bn ? 'রিকোয়েস্ট জমা হয়েছে!' : 'Request submitted!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  const submitTruckRent = async () => {
    if (!rentQty || !rentDate.trim() || !rentLoc.trim() || !rentPhone.trim()) {
      return Alert.alert('Required', bn ? 'মেয়াদ, তারিখ, মোবাইল নম্বর ও লোকেশন দিন' : 'Enter duration, start date, phone & location');
    }
    setLoading(true);
    try {
      await axios.post(`${API}/api/truck/rent-request`, {
        vehicle_type: rentTruckType, duration_text: `${rentQty} ${rentUnit}`, start_date: rentDate.trim(),
        location: rentLoc.trim(), phone: rentPhone.trim(), email: rentEmail.trim(), budget: Number(rentBudget || 0), notes: rentNotes.trim()
      }, { headers: { Authorization: `Bearer ${token}` } });
      setRentBudget(''); setRentNotes(''); loadMyRentals();
      Alert.alert(bn ? 'রিকোয়েস্ট জমা হয়েছে' : 'Truck Rent Submitted', bn ? 'আমাদের কাস্টমার কেয়ার টিম শীঘ্রই আপনার সাথে যোগাযোগ করবে!' : 'Customer care will contact you soon!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Failed'); }
    setLoading(false);
  };

  if (!visible) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.container, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 10) }]}>
        {mode === 'AMBULANCE' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled">
            <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginTop: 12 }}>
              <View style={styles.emgBadge}><MaterialCommunityIcons name="ambulance" size={30} color="#fff" /></View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 22, fontWeight: '900', color: '#0F172A' }}>{bn ? 'ইমার্জেন্সি অ্যাম্বুলেন্স' : 'Emergency Ambulance'}</Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Basic, AC, ICU, NICU, Freezing Van & VIP</Text>
              </View>
            </View>

            <Text style={[styles.lbl, { marginTop: 18 }]}>{bn ? 'মেডিকেল Add-ons (একাধিক সিলেক্ট করা যাবে)' : 'Medical Add-ons (Multi-Select)'}</Text>
            {AMB_ADDONS.map((ad) => {
              const sel = ambAddons.includes(ad.id);
              return (
                <TouchableOpacity key={ad.id} style={styles.checkRow} onPress={() => setAmbAddons(sel ? ambAddons.filter((x) => x !== ad.id) : [...ambAddons, ad.id])}>
                  <MaterialCommunityIcons name={ad.icon} size={22} color={sel ? '#e11d48' : '#64748b'} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', fontSize: 14, color: '#0F172A' }}>{ad.label}</Text>
                    <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700' }}>Local: ৳{ad.loc} • Intercity: ৳{ad.ic}</Text>
                  </View>
                  <Ionicons name={sel ? 'checkbox' : 'square-outline'} size={24} color={sel ? '#e11d48' : '#94a3b8'} />
                </TouchableOpacity>
              );
            })}

            {partnerHospitals.length > 0 && (
              <>
                <Text style={[styles.lbl, { marginTop: 16 }]}>{bn ? 'পার্টনার হাসপাতাল (ইমার্জেন্সি গেট)' : 'Partner Hospital Emergency Gate'}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 12 }}>
                  {partnerHospitals.map((h) => {
                    const sel = ambHospital?.id === h.id;
                    return (
                      <TouchableOpacity key={h.id} style={[styles.hospChip, sel && { backgroundColor: '#0F172A', borderColor: '#00D2B8' }]} onPress={() => setAmbHospital(sel ? null : h)}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                          <MaterialCommunityIcons name="hospital-building" size={16} color={sel ? '#00D2B8' : '#e11d48'} />
                          <Text style={{ fontWeight: '800', fontSize: 12, color: sel ? '#00D2B8' : '#0F172A' }} numberOfLines={1}>{h.name}</Text>
                        </View>
                        <Text style={{ fontSize: 10, color: sel ? '#A3E635' : '#64748b', marginTop: 2 }}>{h.distance_km} km • ICU: {h.avail_icu || 0}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </ScrollView>
              </>
            )}

            <View style={styles.pinRow}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '800', color: '#0F172A' }}>{bn ? 'ড্রাইভার বিডিং চালু করবেন? (ঐচ্ছিক)' : 'Driver Fare Bidding (Optional)'}</Text>
                <Text style={{ fontSize: 11, color: '#64748b' }}>{bn ? 'বন্ধ রাখলে মিটার/ফিক্সড রেটে সরাসরি অ্যাম্বুলেন্স আসবে।' : 'Keep OFF for instant fixed/meter fare.'}</Text>
              </View>
              <Switch value={ambBidding} onValueChange={setAmbBidding} trackColor={{ true: '#e11d48' }} />
            </View>

            <TouchableOpacity style={[styles.navyBtn, { backgroundColor: '#e11d48' }]} onPress={() => {
              if (ambAddons.some((a) => a.includes('Oxygen') || a.includes('Nurse') || a.includes('Doctor'))) {
                Alert.alert(bn ? 'ভেরিফিকেশন নোটিশ' : 'Medical Verification', bn ? 'অক্সিজেন, নার্স বা ডাক্তার চাহিদা নিশ্চিত করতে আমাদের সাপোর্ট টিম কনফার্মেশন কল দেবে।' : 'Support will verify Oxygen/Nurse/Doctor requirement with you.');
              }
              onClose();
              onStartAmbulanceBook({ addons: ambAddons, hospital: ambHospital, isBidding: ambBidding });
            }}>
              <Text style={[styles.navyBtnTxt, { color: '#fff' }]}>{ambHospital ? `${bn ? 'হাসপাতাল গন্তব্য নিশ্চিত করুন' : 'Proceed to'} (${ambHospital.name})` : (bn ? 'পিকআপ ও গন্তব্য দিন →' : 'Select Pickup & Destination →')}</Text>
            </TouchableOpacity>
          </ScrollView>
        )}
        {mode === 'TRUCK' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled">
            <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10, marginBottom: 12 }}>
              <View style={[styles.emgBadge, { backgroundColor: '#f59e0b' }]}><MaterialCommunityIcons name="truck-fast" size={28} color="#0F172A" /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.bigTitle}>{bn ? 'ট্রাক ও মালামাল পরিবহন' : 'Truck & Commercial Cargo'}</Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>Pickup, Covered, Open, Freezer & Dump Truck</Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginBottom: 14 }}>
              <TouchableOpacity onPress={() => setTrkTab('BOOK')} style={[styles.chip, trkTab === 'BOOK' && { backgroundColor: '#0F172A' }]}>
                <Text style={{ fontWeight: '800', color: trkTab === 'BOOK' ? '#A3E635' : '#0F172A' }}>{bn ? 'নতুন ট্রিপ বুক' : 'Book Trip'}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { setTrkTab('RENT'); loadMyRentals(); }} style={[styles.chip, trkTab === 'RENT' && { backgroundColor: '#0F172A' }]}>
                <Text style={{ fontWeight: '800', color: trkTab === 'RENT' ? '#00D2B8' : '#0F172A' }}>{bn ? 'Truck Rent (দিন/মাস ভাড়া)' : 'Truck Rent (Days/Months)'}</Text>
              </TouchableOpacity>
            </View>

            {trkTab === 'BOOK' ? (
              <>
                <Text style={styles.lbl}>{bn ? 'মালামালের ধরন' : 'Goods / Cargo Type'}</Text>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
                  {GOODS_CHIPS.map((gc) => (
                    <TouchableOpacity key={gc} onPress={() => setGoodsType(gc)} style={[styles.chipPill, { marginRight: 6 }, goodsType === gc && { backgroundColor: '#0F172A' }]}>
                      <Text style={{ fontSize: 12, fontWeight: '800', color: goodsType === gc ? '#A3E635' : '#0F172A' }}>{gc}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <TextInput style={styles.input} value={goodsType} onChangeText={setGoodsType} placeholder="e.g. House Shifting / Cement" />

                <Text style={styles.lbl}>{bn ? 'কতজন লেবার / হেল্পার লাগবে?' : 'Labor / Helpers'} (৳{baseLaborRate}/জন)</Text>
                <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>
                  {[{ v: 0, l: 'None' }, { v: 1, l: '1' }, { v: 2, l: '2' }, { v: 3, l: '3' }, { v: 4, l: '4' }].map((n) => (
                    <TouchableOpacity key={n.v} onPress={() => setHelpersCount(n.v)} style={[styles.chipHelper, helpersCount === n.v && { backgroundColor: '#0F172A' }]}>
                      <Text style={{ fontWeight: '900', fontSize: 13, color: helpersCount === n.v ? '#00D2B8' : '#0F172A' }}>{n.l}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                {helpersCount >= 1 && (
                  <View style={styles.floorCalcBox}>
                    <Text style={{ fontWeight: '900', color: '#0F172A', marginBottom: 8 }}>{bn ? 'ফ্লোর ও লিফট ক্যালকুলেটর' : 'Floor & Elevator Calculator'}</Text>
                    <View style={{ flexDirection: 'row', gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>Pickup Floor</Text>
                        <TextInput style={[styles.input, { backgroundColor: '#fff', marginBottom: 6 }]} keyboardType="numeric" value={pickupFloor} onChangeText={setPickupFloor} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 11, fontWeight: '700', color: '#475569' }}>Drop-off Floor</Text>
                        <TextInput style={[styles.input, { backgroundColor: '#fff', marginBottom: 6 }]} keyboardType="numeric" value={dropFloor} onChangeText={setDropFloor} />
                      </View>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginVertical: 4 }}>
                      <Text style={{ fontWeight: '800', fontSize: 13, color: '#0F172A' }}>{bn ? 'লিফট সুবিধা আছে? (Yes / No)' : 'Elevator Available? (Yes / No)'}</Text>
                      <Switch value={elevatorAvail} onValueChange={setElevatorAvail} trackColor={{ true: '#00D2B8' }} />
                    </View>
                    <Text style={{ fontSize: 12, fontWeight: '900', color: '#059669', marginTop: 4 }}>
                      {bn ? `মোট লেবার খরচ: ৳${liveLaborTotal}` : `Total Labor Cost: BDT ${liveLaborTotal}`}
                      {!elevatorAvail && totalFloors > 0 ? ` (৳${stairRate}/floor/labor included)` : ' (Ground/Elevator rate)'}
                    </Text>
                  </View>
                )}

                <View style={styles.pinRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ fontWeight: '800', color: '#0F172A' }}>{bn ? 'ড্রাইভার বিডিং মোড (ড্রাম ট্রাক/অফার)' : 'Driver Bidding Mode (Drum / Custom)'}</Text>
                    <Text style={{ fontSize: 11, color: '#64748b' }}>{bn ? 'বন্ধ রাখলে সরাসরি রাইড-শেয়ারিং রেটে চলবে; অন করলে ড্রাইভাররা ভাড়া বিড করবে।' : 'OFF = Direct fixed rate; ON = Drivers bid fares.'}</Text>
                  </View>
                  <Switch value={trkBidding} onValueChange={setTrkBidding} trackColor={{ true: '#00D2B8' }} />
                </View>

                <TouchableOpacity style={styles.navyBtn} onPress={() => {
                  onClose();
                  onStartTruckBook({
                    goods_type: goodsType, helpers: helpersCount,
                    pickup_floor: Number(pickupFloor || 0), drop_floor: Number(dropFloor || 0),
                    elevator_available: elevatorAvail, isBidding: trkBidding
                  });
                }}>
                  <Text style={styles.navyBtnTxt}>{bn ? 'পিকআপ ও গন্তব্য দিন →' : 'Select Pickup & Destination →'}</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <Text style={styles.lbl}>{bn ? 'কোন ধরনের ট্রাক ভাড়া নিতে চান?' : 'Select Truck Category *'}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>
                  {RENT_TRUCK_CATS.map((tc) => (
                    <TouchableOpacity key={tc} onPress={() => setRentTruckType(tc)} style={[styles.chipPill, rentTruckType === tc && { backgroundColor: '#0F172A' }]}>
                      <Text style={{ fontSize: 11, fontWeight: '800', color: rentTruckType === tc ? '#A3E635' : '#0F172A' }}>{tc}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.lbl}>{bn ? 'কত দিন বা মাসের জন্য লাগবে?' : 'Duration (Days or Months) *'}</Text>
                <View style={{ flexDirection: 'row', gap: 8, marginBottom: 10 }}>
                  <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} keyboardType="numeric" value={rentQty} onChangeText={setRentQty} placeholder="7" />
                  {['Days', 'Months'].map((u) => (
                    <TouchableOpacity key={u} onPress={() => setRentUnit(u)} style={[styles.chip, { flex: 0.7 }, rentUnit === u && { backgroundColor: '#0F172A' }]}>
                      <Text style={{ fontWeight: '800', color: rentUnit === u ? '#00D2B8' : '#0F172A' }}>{u}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
                <Text style={styles.lbl}>{bn ? 'আপনার মোবাইল নম্বর *' : 'Contact Mobile Number *'}</Text>
                <TextInput style={styles.input} keyboardType="phone-pad" value={rentPhone} onChangeText={setRentPhone} placeholder="017XXXXXXXX" />
                <Text style={styles.lbl}>Email (Optional)</Text>
                <TextInput style={styles.input} keyboardType="email-address" autoCapitalize="none" value={rentEmail} onChangeText={setRentEmail} placeholder="example@gmail.com" />
                <Text style={styles.lbl}>{bn ? 'কবে থেকে লাগবে? *' : 'Start Date *'}</Text>
                <TextInput style={styles.input} placeholder="e.g. 15 Dec 2026" value={rentDate} onChangeText={setRentDate} />
                <Text style={styles.lbl}>{bn ? 'কোন লোকেশনের জন্য লাগবে? *' : 'Location *'}</Text>
                <TextInput style={styles.input} placeholder="e.g. Tejgaon, Dhaka" value={rentLoc} onChangeText={setRentLoc} />
                <Text style={styles.lbl}>{bn ? 'প্রস্তাবিত বাজেট (৳ - ঐচ্ছিক)' : 'Offered Budget (BDT - Optional)'}</Text>
                <TextInput style={styles.input} keyboardType="numeric" placeholder="e.g. 25000" value={rentBudget} onChangeText={setRentBudget} />
                <Text style={styles.lbl}>{bn ? 'অতিরিক্ত বিবরণ' : 'Notes (Optional)'}</Text>
                <TextInput style={styles.input} placeholder="Goods type / shift timing..." value={rentNotes} onChangeText={setRentNotes} />
                <TouchableOpacity style={styles.navyBtn} onPress={submitTruckRent} disabled={loading}>
                  {loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{bn ? 'Truck Rent রিকোয়েস্ট পাঠান' : 'Submit Truck Rent Request'}</Text>}
                </TouchableOpacity>
                {myRentals.filter((m) => m.purpose === 'Commercial Cargo Rent').map((mr) => (
                  <View key={mr.id} style={styles.reqCard}>
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontWeight: '800', color: '#0F172A' }}>{mr.vehicle_type}</Text><Text style={{ fontWeight: '900', color: mr.status === 'CONFIRMED' ? '#059669' : '#d97706' }}>{mr.status}</Text></View>
                    <Text style={{ fontSize: 12, color: '#475569' }}>{mr.start_date} • {mr.duration_text} • {mr.location}</Text>
                  </View>
                ))}
              </>
            )}
          </ScrollView>
        )}

        {mode === 'RENTAL' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
            <Text style={styles.bigTitle}>{t.hourlyTitle}</Text>
            <Text style={{ color: '#64748b', marginBottom: 24 }}>{t.hourlySub}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', textAlign: 'center', marginBottom: 14 }}>{t.howMuchTime}</Text>
            <View style={styles.hourRow}>
              <TouchableOpacity style={styles.circleBtn} onPress={() => setHours(Math.max(1, hours - 1))}><Ionicons name="remove" size={24} color="#0F172A" /></TouchableOpacity>
              <View style={{ alignItems: 'center' }}><Text style={{ fontSize: 34, fontWeight: '900' }}>{hours} hr</Text><Text style={{ color: '#00D2B8', fontWeight: '700' }}>{hours * 15} km included</Text></View>
              <TouchableOpacity style={styles.circleBtn} onPress={() => setHours(Math.min(12, hours + 1))}><Ionicons name="add" size={24} color="#0F172A" /></TouchableOpacity>
            </View>
            <TouchableOpacity style={[styles.navyBtn, { marginTop: 20 }]} onPress={() => { onClose(); onStartRentalBook(hours); }}>
              <Text style={styles.navyBtnTxt}>{bn ? 'পিকআপ ও গন্তব্য লোকেশন সেট করুন →' : `Set Pickup & Destination (${hours} hr) →`}</Text>
            </TouchableOpacity>
          </ScrollView>
        )}

        {mode === 'PARCEL' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
            <Text style={styles.bigTitle}>{t.parcelTitle}</Text>
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 16 }}>{[{ k: 'SENDING', l: t.imSending }, { k: 'RECEIVING', l: t.imReceiving }].map((d) => <TouchableOpacity key={d.k} onPress={() => setParcelDir(d.k)} style={[styles.chip, parcelDir === d.k && { borderColor: '#0F172A', borderWidth: 2 }]}><Text style={{ fontWeight: '800' }}>{d.l}</Text></TouchableOpacity>)}</View>
            <Text style={styles.lbl}>{t.recName}</Text><TextInput style={styles.input} value={recName} onChangeText={setRecName} />
            <Text style={styles.lbl}>{t.recPhone}</Text><TextInput style={styles.input} keyboardType="phone-pad" value={recPhone} onChangeText={setRecPhone} />
            <Text style={styles.lbl}>{t.building}</Text><TextInput style={styles.input} value={recBuilding} onChangeText={setRecBuilding} />
            <Text style={styles.lbl}>{t.dropOpts}</Text>
            <View style={{ flexDirection: 'row', gap: 6, marginBottom: 12 }}>{['Meet at curb', 'Leave in lobby', 'Meet at door'].map((o) => <TouchableOpacity key={o} onPress={() => setDropOpt(o)} style={[styles.chipPill, dropOpt === o && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 11, fontWeight: '700', color: dropOpt === o ? '#00D2B8' : '#0F172A' }}>{o}</Text></TouchableOpacity>)}</View>
            <Text style={styles.lbl}>{t.instr}</Text><TextInput style={styles.input} value={parcelInstr} onChangeText={setParcelInstr} />
            <View style={styles.pinRow}><View style={{ flex: 1 }}><Text style={{ fontWeight: '800' }}>{t.pinConf}</Text><Text style={{ fontSize: 11, color: '#64748b' }}>{t.pinSub}</Text></View><Switch value={usePin} onValueChange={setUsePin} trackColor={{ true: '#00D2B8' }} /></View>
            <TouchableOpacity style={styles.navyBtn} onPress={() => { if (!recName || !recPhone) return Alert.alert('Required', 'Enter recipient name & phone'); const pin = usePin ? String(Math.floor(1000 + Math.random() * 9000)) : null; onClose(); onStartParcelBook({ direction: parcelDir, recipient_name: recName, recipient_phone: recPhone, building: recBuilding, drop_option: dropOpt, instructions: parcelInstr, pin_code: pin }); }}><Text style={styles.navyBtnTxt}>{t.selectDropBtn}</Text></TouchableOpacity>
          </ScrollView>
        )}

        {mode === 'MONTHLY' && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="none">
            <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
            <Text style={styles.bigTitle}>{t.monthlyFormTitle}</Text>
            <Text style={{ color: '#64748b', marginBottom: 14 }}>{t.monthlyFormSub}</Text>
            <Text style={styles.lbl}>{t.vehTypeLbl}</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 }}>{['Sedan Car (Go)', 'Premium Sedan', 'Noah XL (7-Seat)', 'HiAce (12-Seat)'].map((v) => <TouchableOpacity key={v} onPress={() => setMVeh(v)} style={[styles.chipPill, mVeh === v && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 12, fontWeight: '700', color: mVeh === v ? '#00D2B8' : '#0F172A' }}>{v}</Text></TouchableOpacity>)}</View>
            <Text style={styles.lbl}>{t.brandLbl}</Text><TextInput style={styles.input} placeholder="Toyota Premio / Noah" value={mBrand} onChangeText={setMBrand} />
            <Text style={styles.lbl}>{t.purposeLbl}</Text><View style={{ flexDirection: 'row', gap: 10, marginBottom: 12 }}>{['Personal', 'Business'].map((p) => <TouchableOpacity key={p} onPress={() => setMPurpose(p)} style={[styles.chip, mPurpose === p && { backgroundColor: '#0F172A' }]}><Text style={{ fontWeight: '800', color: mPurpose === p ? '#A3E635' : '#0F172A' }}>{p}</Text></TouchableOpacity>)}</View>
            <View style={{ flexDirection: 'row', gap: 8 }}><View style={{ flex: 1 }}><Text style={styles.lbl}>{t.dateLbl}</Text><TextInput style={styles.input} placeholder="10 Dec 2026" value={mDate} onChangeText={setMDate} /></View><View style={{ flex: 1 }}><Text style={styles.lbl}>{t.timeLbl}</Text><TextInput style={styles.input} value={mTime} onChangeText={setMTime} /></View></View>
            <Text style={styles.lbl}>{t.durLbl}</Text><TextInput style={styles.input} value={mDur} onChangeText={setMDur} />
            <Text style={styles.lbl}>{t.fuelLbl}</Text><View style={{ flexDirection: 'row', gap: 8, marginBottom: 12 }}>{['Without Fuel', 'With Fuel & All Expense'].map((f) => <TouchableOpacity key={f} onPress={() => setMFuel(f)} style={[styles.chip, mFuel === f && { backgroundColor: '#0F172A' }]}><Text style={{ fontSize: 12, fontWeight: '800', color: mFuel === f ? '#00D2B8' : '#0F172A' }}>{f}</Text></TouchableOpacity>)}</View>
            <Text style={styles.lbl}>{t.budgetLbl}</Text><TextInput style={styles.input} keyboardType="numeric" placeholder="45000" value={mBudget} onChangeText={setMBudget} />
            <Text style={styles.lbl}>{t.mobilePh}</Text><TextInput style={styles.input} keyboardType="phone-pad" value={mPhone} onChangeText={setMPhone} />
            <Text style={styles.lbl}>Email</Text><TextInput style={styles.input} keyboardType="email-address" value={mEmail} onChangeText={setMEmail} />
            <Text style={styles.lbl}>{t.locLbl}</Text><TextInput style={styles.input} value={mLoc} onChangeText={setMLoc} />
            <Text style={styles.lbl}>{t.notesLbl}</Text><TextInput style={styles.input} value={mNotes} onChangeText={setMNotes} />
            <TouchableOpacity style={styles.navyBtn} onPress={submitMonthly} disabled={loading}>{loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={styles.navyBtnTxt}>{t.submitMonthlyBtn}</Text>}</TouchableOpacity>
            {myRentals.filter((m) => m.purpose !== 'Commercial Cargo Rent').map((mr) => <View key={mr.id} style={styles.reqCard}><View style={{ flexDirection: 'row', justifyContent: 'space-between' }}><Text style={{ fontWeight: '800', color: '#0F172A' }}>{mr.vehicle_type} • {mr.brand_model}</Text><Text style={{ fontWeight: '900', color: mr.status === 'CONFIRMED' ? '#059669' : '#d97706' }}>{mr.status}</Text></View><Text style={{ fontSize: 12, color: '#475569' }}>{mr.start_date} • ৳{mr.offered_budget}</Text></View>)}
          </ScrollView>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' }, bigTitle: { fontSize: 22, fontWeight: '900', color: '#0F172A' },
  hourRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', marginVertical: 14 },
  circleBtn: { width: 52, height: 52, borderRadius: 26, backgroundColor: '#f1f5f9', alignItems: 'center', justifyContent: 'center' },
  chipPill: { backgroundColor: '#f1f5f9', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 20 },
  chip: { flex: 1, backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  chipHelper: { width: 54, height: 46, backgroundColor: '#f1f5f9', borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  floorCalcBox: { backgroundColor: '#f0fdfa', padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: '#00D2B8', marginBottom: 12 },
  lbl: { fontSize: 12, fontWeight: '800', color: '#334155', marginBottom: 6 }, input: { backgroundColor: '#f1f5f9', padding: 13, borderRadius: 12, marginBottom: 12, fontSize: 14 },
  pinRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#f8fafc', padding: 14, borderRadius: 14, marginBottom: 14, gap: 10, borderWidth: 1, borderColor: '#e2e8f0' },
  navyBtn: { backgroundColor: '#0F172A', padding: 16, borderRadius: 14, alignItems: 'center', marginBottom: 24 },
  navyBtnTxt: { color: '#00D2B8', fontWeight: '800', fontSize: 15 },
  reqCard: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#e2e8f0', marginBottom: 8 },
  emgBadge: { width: 50, height: 50, borderRadius: 16, backgroundColor: '#e11d48', alignItems: 'center', justifyContent: 'center' },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderColor: '#f1f5f9' },
  hospChip: { backgroundColor: '#f8fafc', padding: 12, borderRadius: 14, borderWidth: 1.5, borderColor: '#e2e8f0', marginRight: 8, minWidth: 160 }
});