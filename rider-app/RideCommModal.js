import React, { useState, useEffect, useRef } from 'react';
import {
  Modal, View, Text, TouchableOpacity, TextInput, FlatList,
  ActivityIndicator, Alert, StyleSheet, KeyboardAvoidingView, Platform, Animated, Vibration
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AudioModule, RecordingPresets, setAudioModeAsync, useAudioRecorder, createAudioPlayer } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';
import axios from 'axios';

function makeToneWavB64(isIncoming) {
  const sr = 8000, dur = isIncoming ? 1.4 : 1.6, n = Math.floor(sr * dur);
  const buf = new Uint8Array(44 + n * 2);
  const w32 = (o, v) => { buf[o]=v&255; buf[o+1]=(v>>8)&255; buf[o+2]=(v>>16)&255; buf[o+3]=(v>>24)&255; };
  const w16 = (o, v) => { buf[o]=v&255; buf[o+1]=(v>>8)&255; };
  'RIFF'.split('').forEach((c,i)=>buf[i]=c.charCodeAt(0)); w32(4, 36 + n*2);
  'WAVEfmt '.split('').forEach((c,i)=>buf[8+i]=c.charCodeAt(0)); w32(16,16); w16(20,1); w16(22,1); w32(24,sr); w32(28,sr*2); w16(32,2); w16(34,16);
  'data'.split('').forEach((c,i)=>buf[36+i]=c.charCodeAt(0)); w32(40, n*2);
  const notes = isIncoming ? [523.25, 659.25, 783.99, 1046.5] : [440, 480];
  for (let i = 0; i < n; i++) {
    const t = i / sr; let s = 0;
    if (isIncoming) {
      const idx = Math.floor(t / 0.22);
      if (idx < notes.length) {
        const lt = t - idx * 0.22, env = Math.exp(-lt * 6);
        s = Math.sin(2 * Math.PI * notes[idx] * t) * 0.45 * env;
      }
    } else if (t < 0.75) {
      s = (Math.sin(2 * Math.PI * 440 * t) + Math.sin(2 * Math.PI * 480 * t)) * 0.18;
    }
    const val = Math.max(-32767, Math.min(32767, Math.round(s * 32767)));
    w16(44 + i * 2, val < 0 ? val + 65536 : val);
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < buf.length; i += 3) {
    const a = buf[i], b = i+1 < buf.length ? buf[i+1] : 0, c = i+2 < buf.length ? buf[i+2] : 0;
    out += chars[a>>2] + chars[((a&3)<<4)|(b>>4)] + (i+1<buf.length?chars[((b&15)<<2)|(c>>6)]:'=') + (i+2<buf.length?chars[c&63]:'=');
  }
  return out;
}

export default function RideCommModal({
  visible, mode = 'CHAT', incoming = false, onClose, rideId, role,
  peerName, peerAvatar, peerPhone, peerRating = '5.0',
  token, API, socket, lang = 'bn'
}) {
  const bn = lang === 'bn';
  const [activeTab, setActiveTab] = useState(mode);
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [callState, setCallState] = useState('IDLE');
  const [callSec, setCallSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(true);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [recChatVoice, setRecChatVoice] = useState(false);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const flatListRef = useRef(null);
  const timerRef = useRef(null);
  const ringRef = useRef(null);
  const peerRole = role === 'RIDER' ? 'DRIVER' : 'RIDER';

  const stopRing = () => {
    try { ringRef.current?.pause(); ringRef.current?.remove?.(); } catch {}
    ringRef.current = null;
    try { Vibration.cancel(); } catch {}
  };

  useEffect(() => {
    setActiveTab(mode);
    if (visible && incoming) { setCallState('INCOMING'); setActiveTab('CALL'); }
    if (!visible) stopRing();
  }, [mode, visible, incoming]);

  useEffect(() => {
    if (visible && (callState === 'INCOMING' || callState === 'DIALING')) {
      (async () => {
        try {
          stopRing();
          await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
          const fname = callState === 'INCOMING' ? 'z_in_ring.wav' : 'z_out_dial.wav';
          const uri = `${FileSystem.cacheDirectory}${fname}`;
          await FileSystem.writeAsStringAsync(uri, makeToneWavB64(callState === 'INCOMING'), { encoding: 'base64' });
          const p = createAudioPlayer({ uri });
          p.loop = true; p.volume = 1.0; p.play();
          ringRef.current = p;
        } catch {}
      })();
      if (callState === 'INCOMING') { try { Vibration.vibrate([0, 600, 400], true); } catch {} }
      return () => stopRing();
    } else {
      stopRing();
    }
  }, [visible, callState]);

  useEffect(() => {
    if (callState === 'DIALING' || callState === 'INCOMING') {
      const loop = Animated.loop(Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.25, duration: 800, useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 800, useNativeDriver: true })
      ]));
      loop.start();
      return () => loop.stop();
    } else if (callState === 'CONNECTED') {
      pulseAnim.setValue(1);
      setCallSec(0);
      timerRef.current = setInterval(() => setCallSec(s => s + 1), 1000);
      return () => clearInterval(timerRef.current);
    } else {
      pulseAnim.setValue(1);
      clearInterval(timerRef.current);
    }
  }, [callState]);

  const playBase64Audio = async (b64) => {
    if (!b64) return;
    try {
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = `${FileSystem.cacheDirectory}rx_${Date.now()}.m4a`;
      await FileSystem.writeAsStringAsync(uri, b64, { encoding: 'base64' });
      const player = createAudioPlayer({ uri });
      player.play();
    } catch {}
  };

  const loadChat = async () => {
    if (!rideId || !token) return;
    try {
      setLoading(true);
      const res = await axios.get(`${API}/api/rides/${rideId}/chat`, { headers: { Authorization: `Bearer ${token}` } });
      setMessages(res.data?.messages || []);
    } catch {} finally { setLoading(false); }
  };

  useEffect(() => { if (visible && activeTab === 'CHAT') loadChat(); }, [visible, activeTab, rideId]);

  useEffect(() => {
    if (!socket) return;
    const onMsg = (msg) => {
      if (Number(msg.ride_id) === Number(rideId)) {
        setMessages(prev => [...prev.filter(m => m.id !== msg.id), msg]);
        if (msg.msg_type === 'VOICE' && msg.sender_role !== role && msg.audio_b64) playBase64Audio(msg.audio_b64);
        setTimeout(() => flatListRef.current?.scrollToEnd?.({ animated: true }), 150);
      }
    };
    const onCallIn = (d) => { if (Number(d.rideId) === Number(rideId)) { setCallState('INCOMING'); setActiveTab('CALL'); } };
    const onCallAns = (d) => { if (Number(d.rideId) === Number(rideId)) setCallState('CONNECTED'); };
    const onCallEnd = (d) => { if (Number(d.rideId) === Number(rideId)) { setCallState('IDLE'); if (activeTab === 'CALL') onClose(); } };
    const onVoice = (d) => { if (Number(d.rideId) === Number(rideId) && d.audio_b64 && !isMuted) playBase64Audio(d.audio_b64); };

    socket.on('ride_chat_message', onMsg);
    socket.on('online_call_incoming', onCallIn);
    socket.on('online_call_answered', onCallAns);
    socket.on('online_call_ended', onCallEnd);
    socket.on('online_call_voice_chunk', onVoice);
    return () => {
      socket.off('ride_chat_message', onMsg);
      socket.off('online_call_incoming', onCallIn);
      socket.off('online_call_answered', onCallAns);
      socket.off('online_call_ended', onCallEnd);
      socket.off('online_call_voice_chunk', onVoice);
    };
  }, [socket, rideId, activeTab, isMuted]);

  const sendMessage = async (txt) => {
    const content = (txt || inputText).trim();
    if (!content) return;
    setInputText('');
    try {
      await axios.post(`${API}/api/rides/${rideId}/chat`, { msg_type: 'TEXT', content }, { headers: { Authorization: `Bearer ${token}` } });
    } catch (e) { Alert.alert('Error', e.response?.data?.error || e.message || 'Message not sent'); }
  };

  const startVoiceRec = async (forCall = true) => {
    try {
      const p = await AudioModule.requestRecordingPermissionsAsync();
      if (!p.granted) return Alert.alert('Mic Permission', bn ? 'কথা বলতে মাইক্রোফোনের অনুমতি দিন' : 'Allow microphone permission');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      if (forCall) setIsSpeaking(true); else setRecChatVoice(true);
    } catch {}
  };

  const stopVoiceRecAndSend = async (forCall = true) => {
    try {
      if (forCall) setIsSpeaking(false); else setRecChatVoice(false);
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      if (!recorder.uri) return;
      const b64 = await FileSystem.readAsStringAsync(recorder.uri, { encoding: 'base64' });
      if (!b64) return;
      if (forCall) {
        socket?.emit('online_call_voice', { rideId, toRole: peerRole, audio_b64: b64 });
      } else {
        await axios.post(`${API}/api/rides/${rideId}/chat`, { msg_type: 'VOICE', content: '🎤 Voice message', audio_b64: b64 }, { headers: { Authorization: `Bearer ${token}` } });
      }
    } catch {}
  };

  const startOnlineCall = () => {
    setCallState('DIALING');
    socket?.emit('online_call_ring', { rideId, fromRole: role, toRole: peerRole, fromName: role === 'RIDER' ? 'Rider' : 'Driver' });
  };
  const acceptCall = () => {
    setCallState('CONNECTED');
    socket?.emit('online_call_answer', { rideId, toRole: peerRole });
  };
  const endCall = () => {
    setCallState('IDLE');
    socket?.emit('online_call_end', { rideId, toRole: peerRole });
    if (activeTab === 'CALL') onClose();
  };

  const quickReplies = role === 'RIDER'
    ? ['আমি পিকআপ পয়েন্টে দাঁড়িয়ে আছি', 'গাড়ি কতদূর আসল?', 'আমি কালো শার্ট পরে আছি', 'ধন্যবাদ ভাই']
    : ['আমি ২ মিনিটে আসছি', 'রাস্তায় একটু জ্যাম আছে', 'আমি লোকেশনে পৌঁছে গেছি', 'ঠিক আছে ভাই'];

  const formatSec = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#0F172A" />
          </TouchableOpacity>
          <View style={styles.tabPillWrap}>
            <TouchableOpacity onPress={() => setActiveTab('CHAT')} style={[styles.tabPill, activeTab === 'CHAT' && styles.tabPillActive]}>
              <Ionicons name="chatbubble-ellipses" size={16} color={activeTab === 'CHAT' ? '#FFFFFF' : '#64748B'} />
              <Text style={[styles.tabPillTxt, activeTab === 'CHAT' && styles.tabPillTxtActive]}>{bn ? 'চ্যাট' : 'Chat'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={() => { setActiveTab('CALL'); if (callState === 'IDLE') startOnlineCall(); }} style={[styles.tabPill, activeTab === 'CALL' && { backgroundColor: '#6366F1' }]}>
              <Ionicons name="call" size={16} color={activeTab === 'CALL' ? '#FFFFFF' : '#64748B'} />
              <Text style={[styles.tabPillTxt, activeTab === 'CALL' && { color: '#FFFFFF', fontWeight: '900' }]}>{bn ? 'অডিও কল' : 'Audio Call'}</Text>
            </TouchableOpacity>
          </View>
          <View style={{ width: 40 }} />
        </View>

        {activeTab === 'CALL' ? (
          <View style={styles.callContainer}>
            <View style={styles.callAvatarWrap}>
              <Animated.View style={[styles.callPulseHalo, { transform: [{ scale: pulseAnim }], opacity: callState === 'CONNECTED' ? 0.3 : 0.65 }]} />
              <View style={styles.callAvatarCore}><Ionicons name="person" size={54} color="#00D2B8" /></View>
            </View>
            <Text style={styles.callPeerName}>{peerName || 'User'}</Text>
            <View style={styles.ratingBadge}>
              <Ionicons name="star" size={12} color="#FACC15" />
              <Text style={styles.ratingTxt}>{peerRating}</Text>
            </View>
            <Text style={styles.callStatusTxt}>
              {callState === 'DIALING' && (bn ? 'কল হচ্ছে... (Ringing)' : 'Ringing...')}
              {callState === 'INCOMING' && (bn ? 'ইনকামিং অনলাইন কল...' : 'Incoming Online Call...')}
              {callState === 'CONNECTED' && (bn ? `কথা চলছে • ${formatSec(callSec)}` : `Connected • ${formatSec(callSec)}`)}
              {callState === 'IDLE' && (bn ? 'অনলাইন অডিও কল' : 'Zoddir Audio Call')}
            </Text>

            {callState === 'CONNECTED' && (
              <TouchableOpacity
                activeOpacity={0.85}
                onPressIn={() => startVoiceRec(true)}
                onPressOut={() => stopVoiceRecAndSend(true)}
                style={[styles.pttBtn, isSpeaking && { backgroundColor: '#10B981', borderColor: '#FFFFFF' }]}
              >
                <Ionicons name="mic" size={26} color="#FFFFFF" />
                <Text style={styles.pttTxt}>
                  {isSpeaking ? (bn ? 'কথা শোনা যাচ্ছে...' : 'Speaking... Release to Send') : (bn ? 'চেপে ধরে কথা বলুন' : 'Hold to Speak')}
                </Text>
              </TouchableOpacity>
            )}

            <View style={{ height: 28 }} />

            {callState === 'INCOMING' ? (
              <View style={styles.incomingBtnRow}>
                <TouchableOpacity onPress={endCall} style={[styles.callCircleBtn, { backgroundColor: '#E11D48' }]}>
                  <Ionicons name="call-outline" size={28} color="#FFFFFF" />
                  <Text style={styles.callBtnSubTxt}>{bn ? 'কাটুন' : 'Decline'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={acceptCall} style={[styles.callCircleBtn, { backgroundColor: '#10B981' }]}>
                  <Ionicons name="call" size={28} color="#FFFFFF" />
                  <Text style={styles.callBtnSubTxt}>{bn ? 'ধরুন' : 'Accept'}</Text>
                </TouchableOpacity>
              </View>
            ) : callState === 'IDLE' ? (
              <TouchableOpacity onPress={startOnlineCall} style={styles.startCallBigBtn}>
                <Ionicons name="call" size={22} color="#FFFFFF" />
                <Text style={styles.startCallBigTxt}>{bn ? 'কল শুরু করুন' : 'Start Call'}</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.inCallControlsRow}>
                <TouchableOpacity onPress={() => setIsMuted(!isMuted)} style={[styles.smallCtrlBtn, isMuted && { backgroundColor: '#E11D48' }]}>
                  <Ionicons name={isMuted ? 'volume-mute' : 'volume-high'} size={22} color="#FFFFFF" />
                  <Text style={styles.smallCtrlTxt}>{isMuted ? 'Muted' : 'Audio'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={endCall} style={[styles.callCircleBtn, { backgroundColor: '#E11D48', width: 68, height: 68, borderRadius: 34 }]}>
                  <Ionicons name="call" size={32} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setIsSpeaker(!isSpeaker)} style={[styles.smallCtrlBtn, isSpeaker && { backgroundColor: '#6366F1' }]}>
                  <Ionicons name="headset" size={22} color="#FFFFFF" />
                  <Text style={styles.smallCtrlTxt}>{isSpeaker ? 'Speaker' : 'Phone'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          <View style={styles.chatContainer}>
            {loading ? (
              <View style={{ flex: 1, justifyContent: 'center' }}><ActivityIndicator size="small" color="#00D2B8" /></View>
            ) : (
              <FlatList
                ref={flatListRef}
                data={messages}
                keyExtractor={(item) => String(item.id)}
                contentContainerStyle={{ padding: 16, paddingBottom: 10 }}
                renderItem={({ item }) => {
                  const isMine = item.sender_role === role;
                  return (
                    <View style={[styles.msgRow, isMine ? { justifyContent: 'flex-end' } : { justifyContent: 'flex-start' }]}>
                      <View style={[styles.msgBubble, isMine ? styles.msgBubbleMine : styles.msgBubblePeer]}>
                        {item.msg_type === 'VOICE' ? (
                          <TouchableOpacity onPress={() => playBase64Audio(item.audio_b64)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                            <Ionicons name="play-circle" size={24} color={isMine ? '#00D2B8' : '#6366F1'} />
                            <Text style={[styles.msgText, isMine ? styles.msgTextMine : styles.msgTextPeer]}>{bn ? 'ভয়েস মেসেজ (শুনতে চাপুন)' : 'Voice Note (Tap to play)'}</Text>
                          </TouchableOpacity>
                        ) : (
                          <Text style={[styles.msgText, isMine ? styles.msgTextMine : styles.msgTextPeer]}>{item.content}</Text>
                        )}
                        <Text style={[styles.msgTime, isMine ? { color: '#94A3B8' } : { color: '#64748B' }]}>
                          {new Date(item.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </Text>
                      </View>
                    </View>
                  );
                }}
                ListEmptyComponent={
                  <View style={{ alignItems: 'center', marginTop: 40 }}>
                    <Ionicons name="chatbubbles-outline" size={44} color="#CBD5E1" />
                    <Text style={{ color: '#94A3B8', marginTop: 8, fontSize: 13, fontWeight: '700' }}>{bn ? 'এখনই লাইভ মেসেজ পাঠান' : 'No messages yet. Send a message!'}</Text>
                  </View>
                }
              />
            )}

            <View style={styles.chipsWrap}>
              <FlatList
                horizontal showsHorizontalScrollIndicator={false} data={quickReplies} keyExtractor={(item) => item}
                renderItem={({ item }) => (
                  <TouchableOpacity onPress={() => sendMessage(item)} style={styles.chipBtn}><Text style={styles.chipTxt}>{item}</Text></TouchableOpacity>
                )}
                contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}
              />
            </View>

            <View style={styles.inputBar}>
              <TouchableOpacity
                onPressIn={() => startVoiceRec(false)}
                onPressOut={() => stopVoiceRecAndSend(false)}
                style={[styles.micBtn, recChatVoice && { backgroundColor: '#E11D48' }]}
              >
                <Ionicons name="mic" size={20} color="#FFFFFF" />
              </TouchableOpacity>
              <TextInput
                style={styles.chatInput} value={inputText} onChangeText={setInputText}
                placeholder={recChatVoice ? (bn ? 'ভয়েস রেকর্ড হচ্ছে...' : 'Recording voice...') : (bn ? 'মেসেজ লিখুন...' : 'Type a message...')}
                placeholderTextColor="#94A3B8"
              />
              <TouchableOpacity onPress={() => sendMessage()} style={[styles.sendBtn, !inputText.trim() && { backgroundColor: '#E2E8F0' }]} disabled={!inputText.trim()}>
                <Ionicons name="arrow-up" size={20} color={inputText.trim() ? '#FFFFFF' : '#94A3B8'} />
              </TouchableOpacity>
            </View>
          </View>
        )}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8FAFC' },
  header: { paddingTop: Platform.OS === 'ios' ? 50 : 38, paddingBottom: 12, paddingHorizontal: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0' },
  closeBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center' },
  tabPillWrap: { flexDirection: 'row', backgroundColor: '#F1F5F9', borderRadius: 22, padding: 3, gap: 4 },
  tabPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18 },
  tabPillActive: { backgroundColor: '#0F172A' },
  tabPillTxt: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  tabPillTxtActive: { color: '#FFFFFF', fontWeight: '900' },
  callContainer: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, backgroundColor: '#0B0F17' },
  callAvatarWrap: { width: 130, height: 130, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  callPulseHalo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(99, 102, 241, 0.25)', borderWidth: 2, borderColor: '#6366F1' },
  callAvatarCore: { width: 96, height: 96, borderRadius: 48, backgroundColor: '#0F172A', borderWidth: 2.5, borderColor: '#00D2B8', alignItems: 'center', justifyContent: 'center' },
  callPeerName: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', marginTop: 4 },
  ratingBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginTop: 6 },
  ratingTxt: { color: '#FACC15', fontWeight: '800', fontSize: 12 },
  callStatusTxt: { color: '#A3E635', fontSize: 16, fontWeight: '800', marginTop: 18 },
  pttBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 22, backgroundColor: '#6366F1', paddingHorizontal: 24, paddingVertical: 14, borderRadius: 26, borderWidth: 2, borderColor: '#818CF8' },
  pttTxt: { color: '#FFFFFF', fontWeight: '900', fontSize: 14 },
  startCallBigBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#6366F1', paddingHorizontal: 32, paddingVertical: 16, borderRadius: 24, elevation: 6 },
  startCallBigTxt: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  incomingBtnRow: { flexDirection: 'row', gap: 48, alignItems: 'center' },
  callCircleBtn: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', elevation: 6 },
  callBtnSubTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', marginTop: 3 },
  inCallControlsRow: { flexDirection: 'row', alignItems: 'center', gap: 28 },
  smallCtrlBtn: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  smallCtrlTxt: { color: '#CBD5E1', fontSize: 10, fontWeight: '700', marginTop: 2 },
  chatContainer: { flex: 1, backgroundColor: '#F8FAFC' },
  msgRow: { flexDirection: 'row', marginBottom: 10 },
  msgBubble: { maxWidth: '78%', padding: 12, borderRadius: 18 },
  msgBubbleMine: { backgroundColor: '#0F172A', borderBottomRightRadius: 4, marginLeft: 'auto' },
  msgBubblePeer: { backgroundColor: '#FFFFFF', borderBottomLeftRadius: 4, borderWidth: 1, borderColor: '#E2E8F0' },
  msgText: { fontSize: 14, lineHeight: 20 },
  msgTextMine: { color: '#FFFFFF' },
  msgTextPeer: { color: '#0F172A' },
  msgTime: { fontSize: 10, marginTop: 4, alignSelf: 'flex-end' },
  chipsWrap: { paddingVertical: 8, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E2E8F0' },
  chipBtn: { backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16 },
  chipTxt: { color: '#0F172A', fontSize: 12, fontWeight: '700' },
  inputBar: { flexDirection: 'row', alignItems: 'center', padding: 10, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E2E8F0', gap: 8 },
  micBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#6366F1', alignItems: 'center', justifyContent: 'center' },
  chatInput: { flex: 1, backgroundColor: '#F1F5F9', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: '#0F172A' },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' }
});