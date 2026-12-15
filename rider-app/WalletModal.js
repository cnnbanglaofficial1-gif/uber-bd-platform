import React, { useState, useEffect } from 'react';
import { Modal, View, Text, TouchableOpacity, TextInput, ScrollView, ActivityIndicator, Alert, Linking, Image, StyleSheet } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import * as Clipboard from 'expo-clipboard';
import * as FileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';

export default function WalletModal({ visible, onClose, token, API, lang = 'en', onBalanceUpdated, initialOpenRecharge = false }) {
  const bn = lang === 'bn';
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [subTab, setSubTab] = useState('RECHARGE');
  const [selMethod, setSelMethod] = useState('BKASH');
  const [amount, setAmount] = useState('');
  const [trxId, setTrxId] = useState('');
  const [senderNum, setSenderNum] = useState('');
  const [oldPin, setOldPin] = useState('');
  const [newPin, setNewPin] = useState('');

  const headers = { Authorization: `Bearer ${token}` };

  const loadStatus = async () => {
    if (!token) return;
    setLoading(true);
    try {
      const res = await axios.get(`${API}/api/wallet/status`, { headers });
      setData(res.data);
      if (onBalanceUpdated) onBalanceUpdated(Number(res.data.balance || 0));
    } catch (e) {
      Alert.alert('Error', e.response?.data?.error || (bn ? 'ওয়ালেট লোড করা যায়নি' : 'Failed to load wallet'));
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (visible) {
      setUnlocked(false); setPinInput(''); setConfirmPin(''); setPinErr('');
      setSubTab(initialOpenRecharge ? 'RECHARGE' : 'RECHARGE');
      loadStatus();
    }
  }, [visible]);

  const callCare = () => {
    const phone = data?.customer_care_phone || '09600-000000';
    Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`);
  };

  const handleSetPin = async () => {
    if (!/^\d{4}$/.test(pinInput)) return setPinErr(bn ? '৪ ডিজিটের সংখ্যা দিন (যেমন: 1234)' : 'Enter a 4-digit PIN (e.g. 1234)');
    if (pinInput !== confirmPin) return setPinErr(bn ? 'দুটি PIN মিলছে না!' : 'PINs do not match!');
    setLoading(true); setPinErr('');
    try {
      await axios.post(`${API}/api/wallet/pin/set`, { pin: pinInput }, { headers });
      setUnlocked(true); setPinInput(''); setConfirmPin('');
      await loadStatus();
    } catch (e) { setPinErr(e.response?.data?.error || (bn ? 'PIN সেট হয়নি' : 'Could not set PIN')); }
    finally { setLoading(false); }
  };

  const handleVerifyPin = async () => {
    if (!/^\d{4}$/.test(pinInput)) return setPinErr(bn ? '৪ ডিজিটের Wallet PIN দিন' : 'Enter your 4-digit Wallet PIN');
    setLoading(true); setPinErr('');
    try {
      await axios.post(`${API}/api/wallet/pin/verify`, { pin: pinInput }, { headers });
      setUnlocked(true); setPinInput('');
    } catch (e) {
      setPinErr(e.response?.data?.error || (bn ? 'ভুল PIN!' : 'Incorrect PIN!'));
      if (e.response?.data?.locked) loadStatus();
    } finally { setLoading(false); }
  };

  const handleChangePin = async () => {
    if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) return Alert.alert(bn ? 'সতর্কতা' : 'Notice', bn ? 'পুরোনো ও নতুন ৪ ডিজিটের PIN দিন' : 'Enter both old and new 4-digit PINs');
    setLoading(true);
    try {
      await axios.post(`${API}/api/wallet/pin/change`, { old_pin: oldPin, new_pin: newPin }, { headers });
      Alert.alert(bn ? 'সফল!' : 'Success!', bn ? 'আপনার Wallet PIN পরিবর্তন হয়েছে।' : 'Your Wallet PIN has been updated.');
      setOldPin(''); setNewPin(''); setSubTab('RECHARGE');
    } catch (e) {
      Alert.alert(bn ? 'ব্যর্থ' : 'Failed', e.response?.data?.error || (bn ? 'PIN পরিবর্তন হয়নি' : 'Failed to change PIN'));
      loadStatus();
    } finally { setLoading(false); }
  };

  const getMethodObj = (key) => {
    const rm = data?.recharge_methods || {};
    if (key === 'BKASH') return rm.bkash || {};
    if (key === 'NAGAD') return rm.nagad || {};
    if (key === 'ROCKET') return rm.rocket || {};
    if (key === 'BANGLA_QR') return rm.bangla_qr || {};
    return {};
  };

  const handleSubmitRecharge = async () => {
    const amt = Number(amount || 0);
    if (amt < 10) return Alert.alert(bn ? 'সতর্কতা' : 'Notice', bn ? 'সর্বনিম্ন ১০ টাকা রিচার্জ করুন' : 'Minimum recharge is ৳10');
    if (trxId.trim().length < 4) return Alert.alert(bn ? 'সতর্কতা' : 'Notice', bn ? 'সঠিক Transaction ID (TrxID) লিখুন' : 'Enter a valid Transaction ID (TrxID)');
    setLoading(true);
    try {
      const mObj = getMethodObj(selMethod);
      await axios.post(`${API}/api/wallet/recharge-request`, {
        method: selMethod, payment_mode: mObj.mode || 'MANUAL', amount: amt, trx_id: trxId.trim(), sender_number: senderNum.trim()
      }, { headers });
      Alert.alert(bn ? 'রিকোয়েস্ট পাঠানো হয়েছে!' : 'Request Submitted!', bn ? 'অ্যাডমিন চেক করে অনুমোদন দিলেই আপনার ওয়ালেটে টাকা যোগ হবে।' : 'Your balance will be added once Admin verifies & approves.');
      setAmount(''); setTrxId(''); setSenderNum(''); setSubTab('DEPOSITS');
      loadStatus();
    } catch (e) { Alert.alert(bn ? 'ব্যর্থ' : 'Failed', e.response?.data?.error || 'Submit failed'); }
    finally { setLoading(false); }
  };

  const copyNumber = async (txt) => {
    if (!txt) return;
    await Clipboard.setStringAsync(String(txt));
    Alert.alert(bn ? 'কপি হয়েছে!' : 'Copied!', `${txt}`);
  };

  const downloadBanglaQr = async (url) => {
    if (!url) return Alert.alert(bn ? 'পাওয়া যায়নি' : 'Not Available', bn ? 'BanglaQR ছবি এখনো আপলোড করা হয়নি' : 'BanglaQR image is not uploaded yet');
    try {
      const target = `${FileSystem.cacheDirectory}zoddir_bangla_qr_${Date.now()}.png`;
      if (url.startsWith('data:image')) {
        await FileSystem.writeAsStringAsync(target, url.split(',')[1], { encoding: 'base64' });
      } else {
        await FileSystem.downloadAsync(url, target);
      }
      const perm = await MediaLibrary.requestPermissionsAsync();
      if (perm.granted) {
        await MediaLibrary.saveToLibraryAsync(target);
        Alert.alert(bn ? 'ডাউনলোড সফল!' : 'Saved to Gallery!', bn ? 'BanglaQR ছবি আপনার ফোনের গ্যালারিতে সেভ হয়েছে।' : 'BanglaQR saved to your phone gallery.');
      } else {
        await Sharing.shareAsync(target);
      }
    } catch { Alert.alert('Error', bn ? 'QR সেভ করা যায়নি' : 'Could not save QR image'); }
  };
  const methodsList = [
    { key: 'BKASH', title: 'bKash', color: '#E2136E', icon: 'wallet-outline', obj: data?.recharge_methods?.bkash },
    { key: 'NAGAD', title: 'Nagad', color: '#F6921E', icon: 'cash-outline', obj: data?.recharge_methods?.nagad },
    { key: 'ROCKET', title: 'Rocket', color: '#8C3494', icon: 'flash-outline', obj: data?.recharge_methods?.rocket },
    { key: 'BANGLA_QR', title: 'BanglaQR', color: '#059669', icon: 'qr-code-outline', obj: data?.recharge_methods?.bangla_qr }
  ].filter(m => m.obj?.enabled !== false);

  const activeMethodObj = getMethodObj(selMethod);

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1, backgroundColor: '#F8FAFC' }}>
        <View style={st.header}>
          <TouchableOpacity onPress={onClose} style={st.backBtn}><Ionicons name="arrow-back" size={22} color="#fff" /></TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.hTitle}>Zoddir Wallet</Text>
            <Text style={st.hSub}>{bn ? 'নিরাপদ ডিজিটাল ওয়ালেট ও রিচার্জ' : 'Secure Digital Wallet & Recharge'}</Text>
          </View>
          <TouchableOpacity onPress={loadStatus} style={st.backBtn}><Ionicons name="refresh" size={20} color="#00D2B8" /></TouchableOpacity>
        </View>

        {loading && !data ? (
          <View style={st.center}><ActivityIndicator size="large" color="#00D2B8" /></View>
        ) : data?.pin_locked ? (
          <View style={st.pinWrap}>
            <View style={[st.pinCard, { borderColor: '#FECDD3' }]}>
              <View style={[st.iconCircle, { backgroundColor: '#FFE4E6' }]}><Ionicons name="lock-closed" size={34} color="#E11D48" /></View>
              <Text style={st.pinTitle}>{bn ? 'Wallet PIN লক হয়ে গেছে' : 'Wallet PIN Locked'}</Text>
              <Text style={st.pinSub}>{bn ? 'পরপর ভুল PIN দেওয়ার কারণে নিরাপত্তার স্বার্থে আপনার ওয়ালেট লক করা হয়েছে। নতুন PIN সেট করতে কাস্টমার কেয়ারে কল করুন।' : 'Too many wrong PIN attempts. Please call Customer Care to unlock and reset your PIN.'}</Text>
              <TouchableOpacity onPress={callCare} style={[st.primaryBtn, { backgroundColor: '#E11D48' }]}>
                <Ionicons name="call" size={18} color="#fff" />
                <Text style={[st.primaryBtnTxt, { color: '#fff' }]}>{bn ? 'কল করুন' : 'Call Care'}: {data.customer_care_phone}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : !data?.has_pin ? (
          <View style={st.pinWrap}>
            <View style={st.pinCard}>
              <View style={st.iconCircle}><Ionicons name="shield-checkmark" size={34} color="#059669" /></View>
              <Text style={st.pinTitle}>{bn ? '৪ ডিজিটের Wallet PIN সেট করুন' : 'Set 4-Digit Wallet PIN'}</Text>
              <Text style={st.pinSub}>{bn ? 'আপনার ওয়ালেট ও লোকাল বাস ভাড়া সুরক্ষিত রাখতে ৪ সংখ্যার গোপন PIN সেট করুন।' : 'Create a 4-digit PIN to protect your Zoddir Wallet & bus payments.'}</Text>
              <TextInput value={pinInput} onChangeText={setPinInput} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder={bn ? 'নতুন ৪ ডিজিট PIN' : 'New 4-digit PIN'} style={st.pinInput} />
              <TextInput value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder={bn ? 'পুনরায় ৪ ডিজিট PIN দিন' : 'Confirm 4-digit PIN'} style={st.pinInput} />
              {!!pinErr && <Text style={st.errTxt}>{pinErr}</Text>}
              <TouchableOpacity onPress={handleSetPin} style={st.primaryBtn} disabled={loading}>
                <Text style={st.primaryBtnTxt}>{loading ? (bn ? 'অপেক্ষা করুন...' : 'Saving...') : (bn ? 'PIN সেট ও প্রবেশ করুন' : 'Set PIN & Continue')}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : !unlocked ? (
          <View style={st.pinWrap}>
            <View style={st.pinCard}>
              <View style={st.iconCircle}><Ionicons name="keypad" size={32} color="#0F172A" /></View>
              <Text style={st.pinTitle}>{bn ? 'Wallet PIN নিশ্চিত করুন' : 'Enter Wallet PIN'}</Text>
              <Text style={st.pinSub}>{bn ? 'আপনার ব্যালেন্স ও রিচার্জ দেখতে ৪ ডিজিটের PIN দিন।' : 'Confirm your 4-digit PIN to access wallet.'}</Text>
              <TextInput value={pinInput} onChangeText={setPinInput} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="••••" style={[st.pinInput, { fontSize: 24, letterSpacing: 10, textAlign: 'center' }]} />
              {!!pinErr && <Text style={st.errTxt}>{pinErr}</Text>}
              <TouchableOpacity onPress={handleVerifyPin} style={st.primaryBtn} disabled={loading}>
                <Text style={st.primaryBtnTxt}>{loading ? (bn ? 'যাচাই হচ্ছে...' : 'Verifying...') : (bn ? 'ওয়ালেট খুলুন' : 'Unlock Wallet')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={callCare} style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="call-outline" size={16} color="#0284C7" />
                <Text style={{ color: '#0284C7', fontWeight: '700', fontSize: 12 }}>{bn ? 'PIN ভুলে গেছেন? কাস্টমার কেয়ারে কল করুন' : 'Forgot PIN? Call Customer Care'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            <View style={st.balCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MaterialCommunityIcons name="shield-check" size={18} color="#A3E635" />
                  <Text style={{ color: '#94A3B8', fontWeight: '700', fontSize: 12 }}>ZODDIR VERIFIED WALLET</Text>
                </View>
                <TouchableOpacity onPress={() => setSubTab('CHANGE_PIN')} style={st.miniPill}>
                  <Text style={{ color: '#00D2B8', fontSize: 11, fontWeight: '800' }}>{bn ? 'PIN পরিবর্তন' : 'Change PIN'}</Text>
                </TouchableOpacity>
              </View>
              <Text style={{ color: '#fff', fontSize: 34, fontWeight: '900', marginTop: 10 }}>৳{Number(data.balance || 0).toFixed(2)}</Text>
              <Text style={{ color: '#CBD5E1', fontSize: 11, marginTop: 4 }}>
                {bn ? `লোকাল বাস ভ্রমণের জন্য ন্যূনতম ৳${data.local_bus_min_wallet} ব্যালেন্স প্রয়োজন` : `Minimum ৳${data.local_bus_min_wallet} required for Local Bus trips`}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', gap: 8, marginVertical: 14 }}>
              {[['RECHARGE', bn ? 'রিচার্জ' : 'Recharge'], ['DEPOSITS', bn ? 'ডিপোজিট হিস্ট্রি' : 'Deposits'], ['LEDGER', bn ? 'লেনদেন' : 'Ledger']].map(([k, lbl]) => (
                <TouchableOpacity key={k} onPress={() => setSubTab(k)} style={[st.tabBtn, subTab === k && st.tabBtnActive]}>
                  <Text style={[st.tabTxt, subTab === k && { color: '#0F172A' }]}>{lbl}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {subTab === 'RECHARGE' && (
              <View style={st.box}>
                <Text style={st.secTitle}>Recharge Your Balance</Text>
                <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>{bn ? 'মাধ্যম বেছে নিয়ে নিচের নম্বরে টাকা পাঠিয়ে TrxID সাবমিট করুন:' : 'Select a method, send money, and submit your TrxID:'}</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  {methodsList.map(m => (
                    <TouchableOpacity key={m.key} onPress={() => setSelMethod(m.key)} style={[st.mChip, selMethod === m.key && { borderColor: m.color, backgroundColor: m.color + '15' }]}>
                      <Ionicons name={m.icon} size={18} color={m.color} />
                      <Text style={{ fontWeight: '800', fontSize: 12, color: '#0F172A' }}>{m.title}</Text>
                    </TouchableOpacity>
                  ))}
                </View>

                <View style={st.payInfoBox}>
                  <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                    <Text style={{ fontSize: 11, fontWeight: '800', color: '#0284C7' }}>{activeMethodObj.mode || 'MANUAL'}</Text>
                    <TouchableOpacity onPress={() => copyNumber(activeMethodObj.number)} style={st.copyBtn}>
                      <Ionicons name="copy-outline" size={14} color="#0F172A" />
                      <Text style={{ fontSize: 11, fontWeight: '800' }}>{bn ? 'কপি' : 'Copy'}</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A', marginTop: 4 }}>{activeMethodObj.number || 'Configured by Admin'}</Text>
                  <Text style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{activeMethodObj.instruction}</Text>
                  {selMethod === 'BANGLA_QR' && !!activeMethodObj.qr_image_url && (
                    <View style={{ alignItems: 'center', marginTop: 10 }}>
                      <Image source={{ uri: activeMethodObj.qr_image_url }} style={{ width: 170, height: 170, borderRadius: 12, borderWidth: 1, borderColor: '#CBD5E1' }} />
                      <TouchableOpacity onPress={() => downloadBanglaQr(activeMethodObj.qr_image_url)} style={st.dlQrBtn}>
                        <Ionicons name="download-outline" size={16} color="#fff" />
                        <Text style={{ color: '#fff', fontWeight: '800', fontSize: 12 }}>{bn ? 'BanglaQR ডাউনলোড / সেভ করুন' : 'Download / Save BanglaQR'}</Text>
                      </TouchableOpacity>
                    </View>
                  )}
                </View>

                <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder={bn ? 'টাকার পরিমাণ (যেমন: 100)' : 'Amount in BDT (e.g. 100)'} style={st.input} />
                <TextInput value={senderNum} onChangeText={setSenderNum} keyboardType="phone-pad" placeholder={bn ? 'যে নম্বর থেকে পাঠিয়েছেন (ঐচ্ছিক)' : 'Sender Number (Optional)'} style={st.input} />
                <TextInput value={trxId} onChangeText={setTrxId} autoCapitalize="characters" placeholder="Transaction ID (TrxID) *" style={st.input} />
                <TouchableOpacity onPress={handleSubmitRecharge} style={st.primaryBtn} disabled={loading}>
                  <Text style={st.primaryBtnTxt}>{loading ? (bn ? 'পাঠানো হচ্ছে...' : 'Submitting...') : (bn ? 'রিচার্জ রিকোয়েস্ট সাবমিট করুন' : 'Submit Recharge Request')}</Text>
                </TouchableOpacity>
              </View>
            )}

            {subTab === 'DEPOSITS' && (
              <View style={st.box}>
                <Text style={st.secTitle}>{bn ? 'ডিপোজিট স্ট্যাটাস ও হিস্ট্রি' : 'Deposit Requests & Status'}</Text>
                {(data.recharges || []).map(r => (
                  <View key={r.id} style={st.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '800', color: '#0F172A' }}>{r.method} · ৳{Number(r.amount)}</Text>
                      <Text style={{ fontSize: 11, color: '#64748B' }}>TrxID: {r.trx_id} · {new Date(r.created_at).toLocaleString()}</Text>
                      {!!r.admin_note && <Text style={{ fontSize: 11, color: '#0284C7' }}>{r.admin_note}</Text>}
                    </View>
                    <View style={[st.badge, { backgroundColor: r.status === 'APPROVED' ? '#DCFCE7' : r.status === 'REJECTED' ? '#FFE4E6' : '#FEF3C7' }]}>
                      <Text style={{ fontSize: 10, fontWeight: '900', color: r.status === 'APPROVED' ? '#166534' : r.status === 'REJECTED' ? '#BE123C' : '#92400E' }}>{r.status}</Text>
                    </View>
                  </View>
                ))}
                {!data.recharges?.length && <Text style={{ color: '#94A3B8', textAlign: 'center', paddingVertical: 20 }}>{bn ? 'কোনো ডিপোজিট রিকোয়েস্ট নেই' : 'No deposit requests yet'}</Text>}
              </View>
            )}

            {subTab === 'LEDGER' && (
              <View style={st.box}>
                <Text style={st.secTitle}>{bn ? 'ওয়ালেট লেনদেন' : 'Wallet Transactions'}</Text>
                {(data.transactions || []).map(tx => (
                  <View key={tx.id} style={st.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: '#0F172A', fontSize: 13 }}>{tx.description || tx.type}</Text>
                      <Text style={{ fontSize: 11, color: '#64748B' }}>{new Date(tx.created_at).toLocaleString()}</Text>
                    </View>
                    <Text style={{ fontWeight: '900', color: Number(tx.amount) >= 0 ? '#059669' : '#E11D48' }}>{Number(tx.amount) >= 0 ? '+' : ''}৳{Number(tx.amount).toFixed(0)}</Text>
                  </View>
                ))}
                {!data.transactions?.length && <Text style={{ color: '#94A3B8', textAlign: 'center', paddingVertical: 20 }}>{bn ? 'কোনো লেনদেন নেই' : 'No transactions yet'}</Text>}
              </View>
            )}

            {subTab === 'CHANGE_PIN' && (
              <View style={st.box}>
                <Text style={st.secTitle}>{bn ? 'Wallet PIN পরিবর্তন' : 'Change Wallet PIN'}</Text>
                <TextInput value={oldPin} onChangeText={setOldPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder={bn ? 'বর্তমান ৪ ডিজিট PIN' : 'Current 4-digit PIN'} style={st.input} />
                <TextInput value={newPin} onChangeText={setNewPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder={bn ? 'নতুন ৪ ডিজিট PIN' : 'New 4-digit PIN'} style={st.input} />
                <TouchableOpacity onPress={handleChangePin} style={st.primaryBtn} disabled={loading}><Text style={st.primaryBtnTxt}>{bn ? 'PIN আপডেট করুন' : 'Update PIN'}</Text></TouchableOpacity>
                <TouchableOpacity onPress={callCare} style={{ marginTop: 12, alignItems: 'center' }}>
                  <Text style={{ color: '#0284C7', fontWeight: '700', fontSize: 12 }}>{bn ? `পুরোনো PIN ভুলে গেলে কাস্টমার কেয়ারে কল করুন (${data.customer_care_phone})` : `Forgot old PIN? Call Care (${data.customer_care_phone})`}</Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

const st = StyleSheet.create({
  header: { backgroundColor: '#0F172A', paddingTop: 46, paddingBottom: 14, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  backBtn: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  hTitle: { color: '#fff', fontSize: 18, fontWeight: '900' },
  hSub: { color: '#94A3B8', fontSize: 11 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  pinWrap: { flex: 1, justifyContent: 'center', padding: 20 },
  pinCard: { backgroundColor: '#fff', borderRadius: 24, padding: 22, borderWidth: 1, borderColor: '#E2E8F0', alignItems: 'center' },
  iconCircle: { width: 64, height: 64, borderRadius: 32, backgroundColor: '#ECFDF5', alignItems: 'center', justifyContent: 'center', marginBottom: 12 },
  pinTitle: { fontSize: 18, fontWeight: '900', color: '#0F172A', textAlign: 'center' },
  pinSub: { fontSize: 12, color: '#64748B', textAlign: 'center', marginTop: 6, marginBottom: 14 },
  pinInput: { width: '100%', backgroundColor: '#F1F5F9', borderRadius: 14, padding: 13, fontSize: 16, fontWeight: '800', marginBottom: 10, borderWidth: 1, borderColor: '#CBD5E1' },
  errTxt: { color: '#E11D48', fontSize: 12, fontWeight: '700', textAlign: 'center', marginBottom: 10 },
  primaryBtn: { width: '100%', backgroundColor: '#00D2B8', borderRadius: 14, padding: 14, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  primaryBtnTxt: { color: '#0F172A', fontWeight: '900', fontSize: 14 },
  balCard: { backgroundColor: '#0F172A', borderRadius: 22, padding: 20, borderWidth: 1, borderColor: '#00D2B844' },
  miniPill: { backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20 },
  tabBtn: { flex: 1, backgroundColor: '#E2E8F0', paddingVertical: 10, borderRadius: 12, alignItems: 'center' },
  tabBtnActive: { backgroundColor: '#00D2B8' },
  tabTxt: { fontSize: 12, fontWeight: '800', color: '#475569' },
  box: { backgroundColor: '#fff', borderRadius: 20, padding: 16, borderWidth: 1, borderColor: '#E2E8F0' },
  secTitle: { fontSize: 16, fontWeight: '900', color: '#0F172A', marginBottom: 8 },
  mChip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 12, borderWidth: 1.5, borderColor: '#E2E8F0', backgroundColor: '#fff' },
  payInfoBox: { backgroundColor: '#F1F5F9', borderRadius: 14, padding: 14, marginBottom: 12, borderWidth: 1, borderColor: '#CBD5E1' },
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#fff', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, borderWidth: 1, borderColor: '#CBD5E1' },
  dlQrBtn: { marginTop: 8, backgroundColor: '#059669', flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 10 },
  input: { backgroundColor: '#F8FAFC', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#CBD5E1', marginBottom: 10, fontSize: 14, fontWeight: '600' },
  rowItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }
});