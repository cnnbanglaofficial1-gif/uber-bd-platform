import React, { useState, useEffect } from 'react';
import { Modal, View, Text, TouchableOpacity, TextInput, ScrollView, ActivityIndicator, Alert, Linking, Image, StyleSheet } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import axios from 'axios';
import * as Clipboard from 'expo-clipboard';

export default function WalletModal({ visible, onClose, token, API, onBalanceUpdated, initialOpenRecharge = false }) {
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState(null);
  const [unlocked, setUnlocked] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [confirmPin, setConfirmPin] = useState('');
  const [pinErr, setPinErr] = useState('');
  const [subTab, setSubTab] = useState('RECHARGE'); // 'RECHARGE' | 'DEPOSITS' | 'LEDGER' | 'CHANGE_PIN'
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
      Alert.alert('Error', e.response?.data?.error || 'ওয়ালেট লোড করা যায়নি');
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (visible) {
      setUnlocked(false);
      setPinInput('');
      setConfirmPin('');
      setPinErr('');
      setSubTab(initialOpenRecharge ? 'RECHARGE' : 'RECHARGE');
      loadStatus();
    }
  }, [visible]);

  const callCare = () => {
    const phone = data?.customer_care_phone || '09600-000000';
    Linking.openURL(`tel:${phone.replace(/\s+/g, '')}`);
  };

  const handleSetPin = async () => {
    if (!/^\d{4}$/.test(pinInput)) return setPinErr('৪ ডিজিটের সংখ্যা দিন (যেমন: 1234)');
    if (pinInput !== confirmPin) return setPinErr('দুটি PIN মিলছে না!');
    setLoading(true); setPinErr('');
    try {
      await axios.post(`${API}/api/wallet/pin/set`, { pin: pinInput }, { headers });
      setUnlocked(true);
      setPinInput(''); setConfirmPin('');
      await loadStatus();
    } catch (e) { setPinErr(e.response?.data?.error || 'PIN সেট হয়নি'); }
    finally { setLoading(false); }
  };

  const handleVerifyPin = async () => {
    if (!/^\d{4}$/.test(pinInput)) return setPinErr('৪ ডিজিটের Wallet PIN দিন');
    setLoading(true); setPinErr('');
    try {
      await axios.post(`${API}/api/wallet/pin/verify`, { pin: pinInput }, { headers });
      setUnlocked(true);
      setPinInput('');
    } catch (e) {
      const msg = e.response?.data?.error || 'ভুল PIN!';
      setPinErr(msg);
      if (e.response?.data?.locked) loadStatus();
    } finally { setLoading(false); }
  };

  const handleChangePin = async () => {
    if (!/^\d{4}$/.test(oldPin) || !/^\d{4}$/.test(newPin)) return Alert.alert('সতর্কতা', 'পুরোনো ও নতুন ৪ ডিজিটের PIN দিন');
    setLoading(true);
    try {
      await axios.post(`${API}/api/wallet/pin/change`, { old_pin: oldPin, new_pin: newPin }, { headers });
      Alert.alert('সফল!', 'আপনার Wallet PIN পরিবর্তন হয়েছে।');
      setOldPin(''); setNewPin(''); setSubTab('RECHARGE');
    } catch (e) {
      Alert.alert('ব্যর্থ', e.response?.data?.error || 'PIN পরিবর্তন হয়নি');
      loadStatus();
    } finally { setLoading(false); }
  };

  const handleSubmitRecharge = async () => {
    const amt = Number(amount || 0);
    if (amt < 10) return Alert.alert('সতর্কতা', 'সর্বনিম্ন ১০ টাকা রিচার্জ করুন');
    if (trxId.trim().length < 4) return Alert.alert('সতর্কতা', 'সঠিক Transaction ID (TrxID) লিখুন');
    setLoading(true);
    try {
      const mObj = getMethodObj(selMethod);
      await axios.post(`${API}/api/wallet/recharge-request`, {
        method: selMethod,
        payment_mode: mObj.mode || 'MANUAL',
        amount: amt,
        trx_id: trxId.trim(),
        sender_number: senderNum.trim()
      }, { headers });
      Alert.alert('রিকোয়েস্ট পাঠানো হয়েছে!', 'অ্যাডমিন চেক করে অনুমোদন দিলেই আপনার ওয়ালেটে টাকা যোগ হবে।');
      setAmount(''); setTrxId(''); setSenderNum('');
      setSubTab('DEPOSITS');
      loadStatus();
    } catch (e) { Alert.alert('ব্যর্থ', e.response?.data?.error || 'সাবমিট করা যায়নি'); }
    finally { setLoading(false); }
  };

  const getMethodObj = (key) => {
    const rm = data?.recharge_methods || {};
    if (key === 'BKASH') return rm.bkash || {};
    if (key === 'NAGAD') return rm.nagad || {};
    if (key === 'ROCKET') return rm.rocket || {};
    if (key === 'BANGLA_QR') return rm.bangla_qr || {};
    return {};
  };

  const copyNumber = async (txt) => {
    if (!txt) return;
    await Clipboard.setStringAsync(String(txt));
    Alert.alert('কপি হয়েছে!', `${txt} কপি করা হয়েছে।`);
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
        {/* Header */}
        <View style={st.header}>
          <TouchableOpacity onPress={onClose} style={st.backBtn}>
            <Ionicons name="arrow-back" size={22} color="#fff" />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={st.hTitle}>Zoddir Wallet</Text>
            <Text style={st.hSub}>নিরাপদ ডিজিটাল ওয়ালেট ও রিচার্জ</Text>
          </View>
          <TouchableOpacity onPress={loadStatus} style={st.backBtn}>
            <Ionicons name="refresh" size={20} color="#00D2B8" />
          </TouchableOpacity>
        </View>

        {loading && !data ? (
          <View style={st.center}><ActivityIndicator size="large" color="#00D2B8" /></View>
        ) : data?.pin_locked ? (
          <View style={st.pinWrap}>
            <View style={[st.pinCard, { borderColor: '#FECDD3' }]}>
              <View style={[st.iconCircle, { backgroundColor: '#FFE4E6' }]}>
                <Ionicons name="lock-closed" size={34} color="#E11D48" />
              </View>
              <Text style={st.pinTitle}>Wallet PIN লক হয়ে গেছে</Text>
              <Text style={st.pinSub}>পরপর ভুল PIN দেওয়ার কারণে নিরাপত্তার স্বার্থে আপনার ওয়ালেট লক করা হয়েছে। নতুন PIN সেট করতে কাস্টমার কেয়ারে কল করুন।</Text>
              <TouchableOpacity onPress={callCare} style={[st.primaryBtn, { backgroundColor: '#E11D48' }]}>
                <Ionicons name="call" size={18} color="#fff" />
                <Text style={st.primaryBtnTxt}>কল করুন: {data.customer_care_phone}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : !data?.has_pin ? (
          <View style={st.pinWrap}>
            <View style={st.pinCard}>
              <View style={st.iconCircle}><Ionicons name="shield-checkmark" size={34} color="#059669" /></View>
              <Text style={st.pinTitle}>৪ ডিজিটের Wallet PIN সেট করুন</Text>
              <Text style={st.pinSub}>আপনার ওয়ালেট ও লোকাল বাস ভাড়া সুরক্ষিত রাখতে ৪ সংখ্যার গোপন PIN সেট করুন।</Text>
              <TextInput value={pinInput} onChangeText={setPinInput} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="নতুন ৪ ডিজিট PIN" style={st.pinInput} />
              <TextInput value={confirmPin} onChangeText={setConfirmPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="পুনরায় ৪ ডিজিট PIN দিন" style={st.pinInput} />
              {!!pinErr && <Text style={st.errTxt}>{pinErr}</Text>}
              <TouchableOpacity onPress={handleSetPin} style={st.primaryBtn} disabled={loading}>
                <Text style={st.primaryBtnTxt}>{loading ? 'অপেক্ষা করুন...' : 'PIN সেট ও প্রবেশ করুন'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : !unlocked ? (
          <View style={st.pinWrap}>
            <View style={st.pinCard}>
              <View style={st.iconCircle}><Ionicons name="keypad" size={32} color="#0F172A" /></View>
              <Text style={st.pinTitle}>Wallet PIN নিশ্চিত করুন</Text>
              <Text style={st.pinSub}>আপনার ব্যালেন্স ও রিচার্জ দেখতে ৪ ডিজিটের PIN দিন।</Text>
              <TextInput value={pinInput} onChangeText={setPinInput} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="••••" style={[st.pinInput, { fontSize: 24, letterSpacing: 10, textAlign: 'center' }]} />
              {!!pinErr && <Text style={st.errTxt}>{pinErr}</Text>}
              <TouchableOpacity onPress={handleVerifyPin} style={st.primaryBtn} disabled={loading}>
                <Text style={st.primaryBtnTxt}>{loading ? 'যাচাই হচ্ছে...' : 'ওয়ালেট খুলুন'}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={callCare} style={{ marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Ionicons name="call-outline" size={16} color="#0284C7" />
                <Text style={{ color: '#0284C7', fontWeight: '700', fontSize: 12 }}>PIN ভুলে গেছেন? কাস্টমার কেয়ারে কল করুন</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
            {/* Balance Card */}
            <View style={st.balCard}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <MaterialCommunityIcons name="shield-check" size={18} color="#A3E635" />
                  <Text style={{ color: '#94A3B8', fontWeight: '700', fontSize: 12 }}>ZODDIR VERIFIED WALLET</Text>
                </View>
                <TouchableOpacity onPress={() => setSubTab('CHANGE_PIN')} style={st.miniPill}>
                  <Text style={{ color: '#00D2B8', fontSize: 11, fontWeight: '800' }}>PIN পরিবর্তন</Text>
                </TouchableOpacity>
              </View>
              <Text style={{ color: '#fff', fontSize: 34, fontWeight: '900', marginTop: 10 }}>৳{Number(data.balance || 0).toFixed(2)}</Text>
              <Text style={{ color: '#CBD5E1', fontSize: 11, marginTop: 4 }}>লোকাল বাস ভ্রমণের জন্য ন্যূনতম ৳{data.local_bus_min_wallet} ব্যালেন্স প্রয়োজন</Text>
            </View>

            {/* Sub Tabs */}
            <View style={{ flexDirection: 'row', gap: 8, marginVertical: 14 }}>
              {[['RECHARGE', 'রিচার্জ'], ['DEPOSITS', 'ডিপোজিট হিস্ট্রি'], ['LEDGER', 'লেনদেন']].map(([k, lbl]) => (
                <TouchableOpacity key={k} onPress={() => setSubTab(k)} style={[st.tabBtn, subTab === k && st.tabBtnActive]}>
                  <Text style={[st.tabTxt, subTab === k && { color: '#0F172A' }]}>{lbl}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {subTab === 'RECHARGE' && (
              <View style={st.box}>
                <Text style={st.secTitle}>Recharge Your Balance</Text>
                <Text style={{ fontSize: 12, color: '#64748B', marginBottom: 10 }}>মাধ্যম বেছে নিয়ে নিচের নম্বরে টাকা পাঠিয়ে TrxID সাবমিট করুন:</Text>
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
                      <Text style={{ fontSize: 11, fontWeight: '800' }}>কপি</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={{ fontSize: 20, fontWeight: '900', color: '#0F172A', marginTop: 4 }}>{activeMethodObj.number || 'Configured by Admin'}</Text>
                  <Text style={{ fontSize: 12, color: '#475569', marginTop: 4 }}>{activeMethodObj.instruction}</Text>
                  {selMethod === 'BANGLA_QR' && !!activeMethodObj.qr_image_url && (
                    <Image source={{ uri: activeMethodObj.qr_image_url }} style={{ width: 160, height: 160, alignSelf: 'center', marginTop: 10, borderRadius: 12 }} />
                  )}
                </View>

                <TextInput value={amount} onChangeText={setAmount} keyboardType="numeric" placeholder="টাকার পরিমাণ (যেমন: 100)" style={st.input} />
                <TextInput value={senderNum} onChangeText={setSenderNum} keyboardType="phone-pad" placeholder="যে নম্বর থেকে পাঠিয়েছেন (ঐচ্ছিক)" style={st.input} />
                <TextInput value={trxId} onChangeText={setTrxId} autoCapitalize="characters" placeholder="Transaction ID (TrxID) *" style={st.input} />
                <TouchableOpacity onPress={handleSubmitRecharge} style={st.primaryBtn} disabled={loading}>
                  <Text style={st.primaryBtnTxt}>{loading ? 'পাঠানো হচ্ছে...' : 'রিচার্জ রিকোয়েস্ট সাবমিট করুন'}</Text>
                </TouchableOpacity>
              </View>
            )}

            {subTab === 'DEPOSITS' && (
              <View style={st.box}>
                <Text style={st.secTitle}>ডিপোজিট স্ট্যাটাস ও হিস্ট্রি</Text>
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
                {!data.recharges?.length && <Text style={{ color: '#94A3B8', textAlign: 'center', paddingVertical: 20 }}>কোনো ডিপোজিট রিকোয়েস্ট নেই</Text>}
              </View>
            )}

            {subTab === 'LEDGER' && (
              <View style={st.box}>
                <Text style={st.secTitle}>ওয়ালেট লেনদেন</Text>
                {(data.transactions || []).map(tx => (
                  <View key={tx.id} style={st.rowItem}>
                    <View style={{ flex: 1 }}>
                      <Text style={{ fontWeight: '700', color: '#0F172A', fontSize: 13 }}>{tx.description || tx.type}</Text>
                      <Text style={{ fontSize: 11, color: '#64748B' }}>{new Date(tx.created_at).toLocaleString()}</Text>
                    </View>
                    <Text style={{ fontWeight: '900', color: Number(tx.amount) >= 0 ? '#059669' : '#E11D48' }}>
                      {Number(tx.amount) >= 0 ? '+' : ''}৳{Number(tx.amount).toFixed(0)}
                    </Text>
                  </View>
                ))}
                {!data.transactions?.length && <Text style={{ color: '#94A3B8', textAlign: 'center', paddingVertical: 20 }}>কোনো লেনদেন নেই</Text>}
              </View>
            )}

            {subTab === 'CHANGE_PIN' && (
              <View style={st.box}>
                <Text style={st.secTitle}>Wallet PIN পরিবর্তন</Text>
                <TextInput value={oldPin} onChangeText={setOldPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="বর্তমান ৪ ডিজিট PIN" style={st.input} />
                <TextInput value={newPin} onChangeText={setNewPin} keyboardType="number-pad" maxLength={4} secureTextEntry placeholder="নতুন ৪ ডিজিট PIN" style={st.input} />
                <TouchableOpacity onPress={handleChangePin} style={st.primaryBtn} disabled={loading}>
                  <Text style={st.primaryBtnTxt}>PIN আপডেট করুন</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={callCare} style={{ marginTop: 12, alignItems: 'center' }}>
                  <Text style={{ color: '#0284C7', fontWeight: '700', fontSize: 12 }}>পুরোনো PIN ভুলে গেলে কাস্টমার কেয়ারে কল করুন ({data.customer_care_phone})</Text>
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
  input: { backgroundColor: '#F8FAFC', borderRadius: 12, padding: 12, borderWidth: 1, borderColor: '#CBD5E1', marginBottom: 10, fontSize: 14, fontWeight: '600' },
  rowItem: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: '#F1F5F9' },
  badge: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 8 }
});