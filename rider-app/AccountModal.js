import React, { useState, useEffect } from 'react';
import {
  StyleSheet, Text, View, Modal, TouchableOpacity, TextInput,
  ScrollView, Image, Alert, ActivityIndicator
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import axios from 'axios';
import { PaymentLogo } from './BrandIcons';
import { STRINGS } from './i18n';

function getGoogleSignin() {
  try {
    const { TurboModuleRegistry } = require('react-native');
    if (!TurboModuleRegistry.get('RNGoogleSignin')) return null;
    return require('@react-native-google-signin/google-signin').GoogleSignin;
  } catch { return null; }
}

export default function AccountModal({
  visible, mode, onClose, user, token, API, onUpdateUser, onLogout,
  paymentMethod, setPaymentMethod, promoCode, setPromoCode, driverInfo, lang, setLang, pubSettings = {}
}) {
  const insets = useSafeAreaInsets();
  const t = STRINGS[lang || 'en'];
  const bn = lang === 'bn';

  const [accTab, setAccTab] = useState('PERSONAL');
  const [name, setName] = useState(user?.name || '');
  const [gender, setGender] = useState(user?.gender || 'Man');
  const [phone, setPhone] = useState(user?.phone || '');
  const [email, setEmail] = useState(user?.email || '');
  const [avatar, setAvatar] = useState(user?.avatar_url || null);

  const [oldPass, setOldPass] = useState('');
  const [newPass, setNewPass] = useState('');
  const [promoInput, setPromoInput] = useState(promoCode || '');
  const [loading, setLoading] = useState(false);
  const [pEditOpen, setPEditOpen] = useState(false);
  const [newPhone, setNewPhone] = useState('');
  const [pOtp, setPOtp] = useState('');
  const [pOtpSent, setPOtpSent] = useState(false);

  const sendPhoneOtp = async () => {
    if (!newPhone.trim()) return Alert.alert('Required', bn ? 'নতুন মোবাইল নম্বর দিন' : 'Enter new mobile number');
    setLoading(true);
    try {
      await axios.post(`${API}/api/profile/phone-otp/send`, { new_phone: newPhone.trim(), dial_code: '+880' }, { headers: { Authorization: `Bearer ${token}` } });
      setPOtpSent(true); Alert.alert('OTP Sent', bn ? 'নতুন নম্বরের WhatsApp-এ ৬ ডিজিটের কোড পাঠানো হয়েছে!' : '6-digit code sent to your new WhatsApp!');
    } catch (e) { Alert.alert('Error', e.response?.data?.error || 'Failed'); }
    setLoading(false);
  };
  const verifyPhoneOtp = async () => {
    if (!pOtp.trim()) return Alert.alert('Required', bn ? '৬ ডিজিটের কোড দিন' : 'Enter 6-digit code');
    setLoading(true);
    try {
      const res = await axios.post(`${API}/api/profile/phone-otp/verify`, { new_phone: newPhone.trim(), dial_code: '+880', code: pOtp.trim() }, { headers: { Authorization: `Bearer ${token}` } });
      setPhone(res.data.user.phone); onUpdateUser(res.data.user);
      setPEditOpen(false); setPOtpSent(false); setNewPhone(''); setPOtp('');
      Alert.alert('Success', bn ? 'মোবাইল নম্বর সফলভাবে পরিবর্তন হয়েছে!' : 'Phone number updated!');
    } catch (e) { Alert.alert('Error', e.response?.data?.error || 'Invalid code'); }
    setLoading(false);
  };

  useEffect(() => {
    if (!visible) return;
    if (user) {
      setName(user.name || ''); setGender(user.gender || 'Man');
      setPhone(user.phone || ''); setEmail(user.email || '');
      setAvatar(user.avatar_url || null);
    }
    setPromoInput(promoCode || '');
    if (mode === 'ACCOUNT') setAccTab('PERSONAL');
  }, [visible, mode, user?.id]);

  const pickPhoto = async () => {
    try {
      const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, quality: 0.3, base64: true });
      if (!res.canceled && res.assets[0]?.base64) {
        const b64 = `data:image/jpeg;base64,${res.assets[0].base64}`;
        setAvatar(b64);
        await axios.put(`${API}/api/auth/profile`, { avatar_url: b64 }, { headers: { Authorization: `Bearer ${token}` } });
        onUpdateUser({ ...user, avatar_url: b64 });
      }
    } catch { Alert.alert('Error', 'Could not update photo'); }
  };

  const savePersonal = async () => {
    if (!name.trim() || !phone.trim()) return Alert.alert('Required', bn ? 'নাম ও মোবাইল নম্বর দিন' : 'Enter name & phone');
    setLoading(true);
    try {
      const res = await axios.put(`${API}/api/auth/profile`, {
        name: name.trim(), gender, phone: user?.phone || phone.trim(),
        email: email.trim().toLowerCase(), avatar_url: avatar
      }, { headers: { Authorization: `Bearer ${token}` } });
      onUpdateUser(res.data.user);
      Alert.alert('Saved', bn ? 'প্রোফাইল তথ্য আপডেট হয়েছে!' : 'Profile updated successfully!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Update failed'); }
    setLoading(false);
  };

  const relinkGoogle = async () => {
    const gs = getGoogleSignin();
    if (!gs) return Alert.alert('APK Required', bn ? 'Google লিংক শুধু EAS Build করা APK-তে কাজ করে।' : 'Google linking works in the built APK.');
    const webId = pubSettings.google_web_client_id;
    if (!webId) return Alert.alert('Setup Needed', 'Google Web Client ID missing in Admin Settings.');
    setLoading(true);
    try {
      gs.configure({ webClientId: webId });
      await gs.hasPlayServices({ showPlayServicesUpdateDialog: true });
      try { await gs.signOut(); } catch {}
      const resp = await gs.signIn();
      const idToken = resp?.data?.idToken || resp?.idToken;
      if (!idToken) throw new Error('No Google ID Token');
      const res = await axios.post(`${API}/api/auth/google-link`, { id_token: idToken }, { headers: { Authorization: `Bearer ${token}` } });
      setEmail(res.data.email);
      onUpdateUser({ ...user, email: res.data.email });
      Alert.alert('Linked!', bn ? `নতুন Google অ্যাকাউন্ট (${res.data.email}) যুক্ত হয়েছে!` : `Linked ${res.data.email} successfully!`);
    } catch (err) {
      if (err?.code !== 'SIGN_IN_CANCELLED') Alert.alert('Google Link', err.response?.data?.error || err.message || 'Failed');
    }
    setLoading(false);
  };

  const changePassword = async () => {
    if (!oldPass || !newPass) return Alert.alert('Required', 'Enter current & new password');
    setLoading(true);
    try {
      await axios.post(`${API}/api/auth/change-password`, { old_password: oldPass, new_password: newPass }, { headers: { Authorization: `Bearer ${token}` } });
      setOldPass(''); setNewPass('');
      Alert.alert('Success', bn ? 'পাসওয়ার্ড পরিবর্তন হয়েছে!' : 'Password updated!');
    } catch (err) { Alert.alert('Error', err.response?.data?.error || 'Wrong current password'); }
    setLoading(false);
  };

  if (!visible) return null;

  const payOptions = [
    { key: 'CASH', title: 'Cash', sub: bn ? 'ড্রাইভারকে নগদ টাকা দিন' : 'Pay driver directly', enabled: true },
    { key: 'BANGLA_QR', title: 'Bangla QR', sub: bn ? 'Bangla QR স্ক্যান করে পেমেন্ট' : 'Scan & pay via Bangla QR', enabled: pubSettings.enable_bkash !== 'false' },
    { key: 'BKASH', title: 'bKash', sub: bn ? 'বিকাশ পেমেন্ট' : 'Pay via bKash', enabled: pubSettings.enable_bkash !== 'false' },
    { key: 'NAGAD', title: 'Nagad', sub: bn ? 'নগদ পেমেন্ট' : 'Pay via Nagad', enabled: pubSettings.enable_nagad !== 'false' },
    { key: 'CARD', title: 'Card', sub: bn ? 'ডেবিট / ক্রেডিট কার্ড' : 'Pay via Card', enabled: pubSettings.enable_card === 'true' }
  ].filter((p) => p.enabled);

  const signOutLabel = t.signOut || (bn ? 'লগআউট করুন' : 'Sign Out');

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={[styles.container, { paddingTop: Math.max(insets.top, 12), paddingBottom: Math.max(insets.bottom, 10) }]}>

        {mode === 'DRIVER_PROFILE' && (
          <ScrollView style={{ flex: 1, padding: 20 }}>
            <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
            <View style={styles.drvBanner}>
              {driverInfo?.driver_avatar ? <Image source={{ uri: driverInfo.driver_avatar }} style={styles.bigAvatar} /> : <View style={styles.bigAvatarPh}><Ionicons name="person" size={44} color="#00D2B8" /></View>}
              <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900', marginTop: 10 }}>{driverInfo?.driver_name || 'Zoddir Driver'}</Text>
              <Text style={{ color: '#A3E635', fontWeight: '800', fontSize: 13, marginTop: 4 }}>★ {driverInfo?.driver_rating || '5.0'} • {driverInfo?.driver_trips || 0} Trips</Text>
            </View>
            <View style={styles.infoBox}>
              <Text style={styles.lbl}>Vehicle Model</Text><Text style={styles.valTxt}>{driverInfo?.vehicle_model || driverInfo?.vehicle_type || '-'}</Text>
              <Text style={[styles.lbl, { marginTop: 12 }]}>Plate Number</Text><Text style={styles.valTxt}>{driverInfo?.plate_number || '-'}</Text>
            </View>
          </ScrollView>
        )}

        {(mode === 'PAY_WITH' || mode === 'WALLET') && (
          <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled">
            <View style={styles.topHeaderRow}>
              <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
              <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A' }}>{bn ? 'পেমেন্ট মেথড ও প্রমো' : 'Payment & Promos'}</Text>
              <View style={{ width: 26 }} />
            </View>
            {payOptions.map((p) => {
              const sel = paymentMethod === p.key;
              return (
                <TouchableOpacity key={p.key} style={[styles.payCard, sel && { borderColor: '#00D2B8', backgroundColor: '#f0fdfa' }]} onPress={() => { setPaymentMethod(p.key); if (mode === 'PAY_WITH') onClose(); }}>
                  <PaymentLogo method={p.key} size={34} />
                  <View style={{ flex: 1 }}><Text style={{ fontWeight: '900', fontSize: 15, color: '#0F172A' }}>{p.title}</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{p.sub}</Text></View>
                  <Ionicons name={sel ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={sel ? '#00D2B8' : '#cbd5e1'} />
                </TouchableOpacity>
              );
            })}
            <Text style={[styles.lbl, { marginTop: 16 }]}>{bn ? 'প্রমো কোড থাকলে দিন' : 'Have a Promo Code?'}</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput style={[styles.input, { flex: 1, marginBottom: 0 }]} placeholder="ZODDIR50" autoCapitalize="characters" value={promoInput} onChangeText={setPromoInput} />
              <TouchableOpacity style={styles.applyBtn} onPress={() => { setPromoCode(promoInput.trim().toUpperCase()); onClose(); }}><Text style={{ color: '#0F172A', fontWeight: '900' }}>Apply</Text></TouchableOpacity>
            </View>
          </ScrollView>
        )}

        {mode === 'ACCOUNT' && (
          <View style={{ flex: 1 }}>
            <View style={[styles.topHeaderRow, { paddingHorizontal: 18, paddingTop: 10 }]}>
              <TouchableOpacity onPress={onClose}><Ionicons name="arrow-back" size={26} color="#0F172A" /></TouchableOpacity>
              <Text style={{ fontSize: 19, fontWeight: '900', color: '#0F172A' }}>Zoddir Account</Text>
              <View style={{ width: 26 }} />
            </View>

            <View style={styles.tabRow}>
              {[{ k: 'HOME', l: 'Home' }, { k: 'PERSONAL', l: 'Personal info' }, { k: 'SECURITY', l: 'Security' }, { k: 'SETTINGS', l: 'Settings' }].map((tb) => {
                const act = accTab === tb.k;
                return (
                  <TouchableOpacity key={tb.k} style={[styles.accTab, act && styles.accTabAct]} onPress={() => setAccTab(tb.k)}>
                    <Text style={{ fontSize: 13, fontWeight: act ? '800' : '600', color: act ? '#0F172A' : '#64748b' }}>{tb.l}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <ScrollView style={{ flex: 1, padding: 20 }} keyboardShouldPersistTaps="handled">
              {accTab === 'HOME' && (
                <View style={{ gap: 14 }}>
                  <View style={styles.infoBox}>
                    <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A' }}>{user?.name}</Text>
                    <Text style={{ fontSize: 13, color: '#64748b', marginTop: 2 }}>{user?.phone} • {user?.email || 'No email'}</Text>
                  </View>
                  <TouchableOpacity style={styles.logoutBtn} onPress={() => { onClose(); onLogout(); }}>
                    <Ionicons name="log-out-outline" size={18} color="#e11d48" style={{ marginRight: 6 }} />
                    <Text style={{ color: '#e11d48', fontWeight: '900', fontSize: 15 }}>{signOutLabel}</Text>
                  </TouchableOpacity>
                </View>
              )}

              {accTab === 'PERSONAL' && (
                <View>
                  <Text style={{ fontSize: 24, fontWeight: '900', color: '#0F172A', marginBottom: 14 }}>Personal info</Text>
                  <TouchableOpacity onPress={pickPhoto} style={{ alignItems: 'center', marginBottom: 18 }}>
                    {avatar ? <Image source={{ uri: avatar }} style={styles.avatarImg} /> : <View style={styles.avatarPh}><Ionicons name="person" size={38} color="#00D2B8" /></View>}
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8 }}>
                      <Ionicons name="camera" size={16} color="#00D2B8" />
                      <Text style={{ color: '#00D2B8', fontWeight: '800', fontSize: 13 }}>Change Photo</Text>
                    </View>
                  </TouchableOpacity>

                  <Text style={styles.lbl}>Name</Text>
                  <TextInput style={styles.input} value={name} onChangeText={setName} />

                  <Text style={styles.lbl}>Gender</Text>
                  <View style={{ flexDirection: 'row', gap: 10, marginBottom: 14 }}>
                    {['Man', 'Woman'].map((g) => (
                      <TouchableOpacity key={g} onPress={() => setGender(g)} style={[styles.genderBtn, gender === g && { backgroundColor: '#0F172A' }]}>
                        <Text style={{ fontWeight: '800', color: gender === g ? '#00D2B8' : '#0F172A' }}>{g}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>

                  <Text style={styles.lbl}>Phone number</Text>
<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 12 }}>
  <TextInput style={[styles.input, { flex: 1, marginBottom: 0, backgroundColor: '#F1F5F9', color: '#475569' }]} value={phone} editable={false} />
  <TouchableOpacity onPress={() => { setPEditOpen(!pEditOpen); setPOtpSent(false); }} style={{ backgroundColor: '#059669', paddingHorizontal: 12, paddingVertical: 12, borderRadius: 12 }}>
    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 11 }}>{pEditOpen ? 'Close' : 'WhatsApp Change'}</Text>
  </TouchableOpacity>
</View>
{pEditOpen && (
  <View style={{ backgroundColor: '#ECFDF5', padding: 12, borderRadius: 14, borderWidth: 1, borderColor: '#10B981', marginBottom: 14 }}>
    <TextInput style={styles.input} placeholder={bn ? 'নতুন নম্বর (017XXXXXXXX)' : 'New Number (017XXXXXXXX)'} keyboardType="phone-pad" value={newPhone} onChangeText={setNewPhone} />
    {!pOtpSent ? (
      <TouchableOpacity onPress={sendPhoneOtp} style={[styles.navyBtn, { backgroundColor: '#059669' }]} disabled={loading}><Text style={styles.navyBtnTxt}>{bn ? 'WhatsApp-এ কোড পাঠান' : 'Send WhatsApp OTP'}</Text></TouchableOpacity>
    ) : (
      <>
        <TextInput style={styles.input} placeholder={bn ? '৬ ডিজিটের WhatsApp কোড' : '6-Digit WhatsApp Code'} keyboardType="number-pad" value={pOtp} onChangeText={setPOtp} />
        <TouchableOpacity onPress={verifyPhoneOtp} style={[styles.navyBtn, { backgroundColor: '#0F172A' }]} disabled={loading}><Text style={styles.navyBtnTxt}>{bn ? 'যাচাই ও নম্বর পরিবর্তন' : 'Verify & Change Number'}</Text></TouchableOpacity>
      </>
    )}
  </View>
)}

                  <Text style={styles.lbl}>Email</Text>
                  <TextInput style={styles.input} keyboardType="email-address" autoCapitalize="none" value={email} onChangeText={setEmail} placeholder="example@gmail.com" />

                  <TouchableOpacity style={styles.linkGoogleBtn} onPress={relinkGoogle} disabled={loading}>
                    <Ionicons name="logo-google" size={16} color="#00D2B8" />
                    <Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 13 }}>{bn ? 'Google অ্যাকাউন্ট লিংক / পরিবর্তন করুন' : 'Link / Switch Google Account'}</Text>
                  </TouchableOpacity>

                  <TouchableOpacity style={styles.navyBtn} onPress={savePersonal} disabled={loading}>
                    {loading ? <ActivityIndicator color="#00D2B8" /> : <Text style={{ color: '#00D2B8', fontWeight: '900', fontSize: 15 }}>Save Changes</Text>}
                  </TouchableOpacity>
                </View>
              )}

              {accTab === 'SECURITY' && (
                <View>
                  <Text style={{ fontSize: 22, fontWeight: '900', color: '#0F172A', marginBottom: 14 }}>Change Password</Text>
                  <Text style={styles.lbl}>Current Password</Text>
                  <TextInput style={styles.input} secureTextEntry value={oldPass} onChangeText={setOldPass} />
                  <Text style={styles.lbl}>New Password</Text>
                  <TextInput style={styles.input} secureTextEntry value={newPass} onChangeText={setNewPass} />
                  <TouchableOpacity style={styles.navyBtn} onPress={changePassword} disabled={loading}><Text style={{ color: '#00D2B8', fontWeight: '900' }}>Update Password</Text></TouchableOpacity>
                </View>
              )}

              {accTab === 'SETTINGS' && (
                <View style={{ gap: 12 }}>
                  <TouchableOpacity style={styles.payCard} onPress={() => setLang(lang === 'en' ? 'bn' : 'en')}>
                    <Ionicons name="globe-outline" size={22} color="#0F172A" />
                    <View style={{ flex: 1 }}><Text style={{ fontWeight: '800', fontSize: 15 }}>Language</Text><Text style={{ fontSize: 12, color: '#64748b' }}>{lang === 'bn' ? 'বাংলা' : 'English'}</Text></View>
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.logoutBtn} onPress={() => { onClose(); onLogout(); }}>
                    <Ionicons name="log-out-outline" size={18} color="#e11d48" style={{ marginRight: 6 }} />
                    <Text style={{ color: '#e11d48', fontWeight: '900', fontSize: 15 }}>{signOutLabel}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#fff' },
  topHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  tabRow: { flexDirection: 'row', borderBottomWidth: 1, borderColor: '#e2e8f0' },
  accTab: { flex: 1, paddingVertical: 12, alignItems: 'center' }, accTabAct: { borderBottomWidth: 3, borderColor: '#00D2B8' },
  avatarImg: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: '#00D2B8' },
  avatarPh: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#00D2B8' },
  lbl: { fontSize: 13, fontWeight: '700', color: '#475569', marginBottom: 6 },
  input: { backgroundColor: '#f1f5f9', padding: 14, borderRadius: 12, marginBottom: 14, fontSize: 15, color: '#0F172A' },
  genderBtn: { flex: 1, backgroundColor: '#f1f5f9', paddingVertical: 14, borderRadius: 12, alignItems: 'center' },
  linkGoogleBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#0F172A', paddingVertical: 12, borderRadius: 12, marginBottom: 12, borderWidth: 1, borderColor: '#00D2B8' },
  navyBtn: { backgroundColor: '#0F172A', paddingVertical: 15, borderRadius: 14, alignItems: 'center', marginBottom: 24 },
  logoutBtn: { backgroundColor: '#ffe4e6', paddingVertical: 14, borderRadius: 14, alignItems: 'center', justifyContent: 'center', flexDirection: 'row' },
  payCard: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: '#f8fafc', padding: 14, borderRadius: 16, borderWidth: 1.5, borderColor: '#e2e8f0', marginBottom: 10 },
  applyBtn: { backgroundColor: '#00D2B8', paddingHorizontal: 18, borderRadius: 12, justifyContent: 'center' },
  drvBanner: { backgroundColor: '#0F172A', padding: 24, borderRadius: 20, alignItems: 'center', marginTop: 14 },
  bigAvatar: { width: 88, height: 88, borderRadius: 44, borderWidth: 3, borderColor: '#00D2B8' },
  bigAvatarPh: { width: 88, height: 88, borderRadius: 44, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  infoBox: { backgroundColor: '#f8fafc', padding: 16, borderRadius: 16, marginTop: 14, borderWidth: 1, borderColor: '#e2e8f0' },
  valTxt: { fontSize: 16, fontWeight: '800', color: '#0F172A' }
});