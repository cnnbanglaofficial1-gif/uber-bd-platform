import React, { useState, useEffect, useRef } from 'react';
import {
  Modal, View, Text, TouchableOpacity, TextInput, FlatList,
  ActivityIndicator, Alert, StyleSheet, KeyboardAvoidingView, Platform, Animated, Vibration
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { WebView } from 'react-native-webview';
import axios from 'axios';
import { AudioModule, createAudioPlayer, setAudioModeAsync } from 'expo-audio';

const WEBRTC_AUDIO_HTML = `<!DOCTYPE html><html><head><meta charset="utf-8"/></head><body>
<audio id="remoteAudio" autoplay playsinline></audio>
<script>
  let pc = null, localStream = null;
  const cfg = {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:openrelay.metered.ca:80' },
      { urls: 'turn:openrelay.metered.ca:80', username: 'openrelay', credential: 'openrelay' },
      { urls: 'turn:openrelay.metered.ca:443', username: 'openrelay', credential: 'openrelay' }
    ]
  };
  function post(type, payload) { window.ReactNativeWebView?.postMessage(JSON.stringify({ type, payload })); }

  async function getStream() {
    if (!localStream) {
      localStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false
      });
    }
    return localStream;
  }

  function setupPeer() {
    if (pc) return pc;
    pc = new RTCPeerConnection(cfg);
    pc.ontrack = (e) => {
      const el = document.getElementById('remoteAudio');
      if (el && e.streams[0]) { el.srcObject = e.streams[0]; el.play().catch(()=>{}); }
    };
    pc.onicecandidate = (e) => { if (e.candidate) post('ICE', e.candidate); };
    return pc;
  }

  window.startCallOffer = async function() {
    try {
      const s = await getStream();
      const p = setupPeer();
      s.getTracks().forEach(t => p.addTrack(t, s));
      const off = await p.createOffer();
      await p.setLocalDescription(off);
      post('OFFER', off);
    } catch (e) { post('ERR', e.message); }
  };

  window.handleOffer = async function(off) {
    try {
      const s = await getStream();
      const p = setupPeer();
      s.getTracks().forEach(t => p.addTrack(t, s));
      await p.setRemoteDescription(new RTCSessionDescription(off));
      const ans = await p.createAnswer();
      await p.setLocalDescription(ans);
      post('ANSWER', ans);
    } catch (e) { post('ERR', e.message); }
  };

  window.handleAnswer = async function(ans) {
    try { if (pc) await pc.setRemoteDescription(new RTCSessionDescription(ans)); } catch (e) {}
  };

  window.handleIce = async function(cand) {
    try { if (pc) await pc.addIceCandidate(new RTCIceCandidate(cand)); } catch (e) {}
  };

  window.setMicMuted = function(muted) {
    if (localStream) localStream.getAudioTracks().forEach(t => { t.enabled = !muted; });
  };

  window.closeCall = function() {
    if (localStream) { localStream.getTracks().forEach(t => t.stop()); localStream = null; }
    if (pc) { pc.close(); pc = null; }
    const el = document.getElementById('remoteAudio');
    if (el) el.srcObject = null;
  };
</script></body></html>`;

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
import { createAudioPlayer, setAudioModeAsync } from 'expo-audio';
import * as FileSystem from 'expo-file-system/legacy';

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
  const [callState, setCallState] = useState('IDLE'); // 'IDLE' | 'DIALING' | 'INCOMING' | 'CONNECTED'
  const [callSec, setCallSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(true);
  const [audioStatus, setAudioStatus] = useState('');

  const webRtcRef = useRef(null);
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
    if (!visible) { stopRing(); webRtcRef.current?.injectJavaScript?.('window.closeCall && window.closeCall(); true;'); }
  }, [mode, visible, incoming]);

  // Ringtone / Dial tone loop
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

  // Connected Timer & Voice Waves
  useEffect(() => {
    if (callState === 'CONNECTED') {
      stopRing();
      setCallSec(0);
      setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true, shouldRouteThroughEarpiece: false }).catch(() => {});
      timerRef.current = setInterval(() => setCallSec(s => s + 1), 1000);
      const waveLoop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.28, duration: 650, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 650, useNativeDriver: true })
        ])
      );
      waveLoop.start();
      return () => { clearInterval(timerRef.current); waveLoop.stop(); };
    } else {
      clearInterval(timerRef.current);
    }
  }, [callState]);

  // Socket listener for Chat & Real-Time WebRTC Call
  useEffect(() => {
    if (!socket) return;
    const onMsg = (msg) => {
      if (Number(msg.ride_id) === Number(rideId)) {
        setMessages(prev => [...prev.filter(m => m.id !== msg.id), msg]);
        setTimeout(() => flatListRef.current?.scrollToEnd?.({ animated: true }), 150);
      }
    };
    const onCallIn = (d) => {
      if (Number(d.rideId) === Number(rideId)) { setCallState('INCOMING'); setActiveTab('CALL'); }
    };
    const onCallAns = (d) => {
      if (Number(d.rideId) === Number(rideId)) {
        setCallState('CONNECTED');
        stopRing();
        setAudioStatus('Connecting audio...');
        setTimeout(() => {
          AudioModule.requestRecordingPermissionsAsync().catch(() => {});
          webRtcRef.current?.injectJavaScript?.('window.startCallOffer && window.startCallOffer(); true;');
        }, 300);
      }
    };
    const onCallEnd = (d) => {
      if (Number(d.rideId) === Number(rideId)) {
        webRtcRef.current?.injectJavaScript?.('window.closeCall && window.closeCall(); true;');
        setCallState('IDLE');
        if (activeTab === 'CALL') onClose();
      }
    };
    const onSignal = (d) => {
      if (Number(d.rideId) === Number(rideId)) {
        if (d.type === 'OFFER') webRtcRef.current?.injectJavaScript?.(`window.handleOffer && window.handleOffer(${JSON.stringify(d.payload)}); true;`);
        else if (d.type === 'ANSWER') webRtcRef.current?.injectJavaScript?.(`window.handleAnswer && window.handleAnswer(${JSON.stringify(d.payload)}); true;`);
        else if (d.type === 'ICE') webRtcRef.current?.injectJavaScript?.(`window.handleIce && window.handleIce(${JSON.stringify(d.payload)}); true;`);
      }
    };

    socket.on('ride_chat_message', onMsg);
    socket.on('online_call_incoming', onCallIn);
    socket.on('online_call_answered', onCallAns);
    socket.on('online_call_ended', onCallEnd);
    socket.on('online_call_signal', onSignal);
    return () => {
      socket.off('ride_chat_message', onMsg);
      socket.off('online_call_incoming', onCallIn);
      socket.off('online_call_answered', onCallAns);
      socket.off('online_call_ended', onCallEnd);
      socket.off('online_call_signal', onSignal);
    };
  }, [socket, rideId, activeTab]);

  const onWebRtcBridgeMessage = (e) => {
    try {
      const data = JSON.parse(e.nativeEvent.data);
      if (data.type === 'OFFER' || data.type === 'ANSWER' || data.type === 'ICE') {
        socket?.emit('online_call_signal', { rideId, toRole: peerRole, type: data.type, payload: data.payload });
      } else if (data.type === 'STATUS') {
        setAudioStatus(String(data.payload || ''));
      } else if (data.type === 'ERR') {
        setAudioStatus('⚠️ ' + String(data.payload || 'Audio error'));
      }
    } catch {}
  };

  const startOnlineCall = () => {
    setCallState('DIALING');
    socket?.emit('online_call_ring', { rideId, fromRole: role, toRole: peerRole, fromName: role === 'RIDER' ? 'Rider' : 'Driver' });
  };
  const acceptCall = async () => {
    try { await AudioModule.requestRecordingPermissionsAsync(); } catch {}
    stopRing();
    setAudioStatus('Connecting audio...');
    setCallState('CONNECTED');
    socket?.emit('online_call_answer', { rideId, toRole: peerRole });
  };
  const endCall = () => {
    webRtcRef.current?.injectJavaScript?.('window.closeCall && window.closeCall(); true;');
    stopRing();
    setCallState('IDLE');
    socket?.emit('online_call_end', { rideId, toRole: peerRole });
    if (activeTab === 'CALL') onClose();
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    webRtcRef.current?.injectJavaScript?.(`window.setMicMuted && window.setMicMuted(${next}); true;`);
  };

  const sendMessage = async (txt) => {
    const content = (txt || inputText).trim();
    if (!content) return;
    setInputText('');
    try {
      await axios.post(`${API}/api/rides/${rideId}/chat`, { msg_type: 'TEXT', content }, { headers: { Authorization: `Bearer ${token}` } });
    } catch (e) { Alert.alert('Error', e.response?.data?.error || 'Message not sent'); }
  };

  const quickReplies = role === 'RIDER'
    ? ['আমি পিকআপ পয়েন্টে দাঁড়িয়ে আছি', 'গাড়ি কতদূর আসল?', 'আমি কালো শার্ট পরে আছি', 'ধন্যবাদ ভাই']
    : ['আমি ২ মিনিটে আসছি', 'রাস্তায় একটু জ্যাম আছে', 'আমি লোকেশনে পৌঁছে গেছি', 'ঠিক আছে ভাই'];

  const formatSec = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.container} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {/* Hidden Native WebRTC Audio Engine */}
        <View style={{ width: 1, height: 1, opacity: 0.01, position: 'absolute' }}>
          <WebView
            ref={webRtcRef}
            source={{ uri: `${API}/webrtc-call.html` }}
            onMessage={onWebRtcBridgeMessage}
            mediaCapturePermissionGrantType="grant"
            onPermissionRequest={(req) => req.grant(req.getResources())}
            allowsInlineMediaPlayback={true}
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled={true}
            domStorageEnabled={true}
            mixedContentMode="always"
          />
        </View>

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

        {/* 1. REAL-TIME TWO-WAY HANDS-FREE WEBRTC CALL SCREEN */}
        {activeTab === 'CALL' ? (
          <View style={styles.callContainer}>
            <View style={styles.callAvatarWrap}>
              <Animated.View style={[styles.callPulseHalo, { transform: [{ scale: pulseAnim }], borderColor: callState === 'CONNECTED' ? '#10B981' : '#6366F1' }]} />
              <View style={[styles.callAvatarCore, callState === 'CONNECTED' && { borderColor: '#10B981' }]}>
                <Ionicons name="person" size={54} color={callState === 'CONNECTED' ? '#10B981' : '#00D2B8'} />
              </View>
            </View>
            <Text style={styles.callPeerName}>{peerName || 'User'}</Text>
            <View style={styles.ratingBadge}>
              <Ionicons name="star" size={12} color="#FACC15" />
              <Text style={styles.ratingTxt}>{peerRating}</Text>
            </View>
            <Text style={[styles.callStatusTxt, callState === 'CONNECTED' && { color: '#10B981' }]}>
              {callState === 'DIALING' && (bn ? 'কল হচ্ছে... (Ringing)' : 'Ringing...')}
              {callState === 'INCOMING' && (bn ? 'ইনকামিং অনলাইন কল...' : 'Incoming Online Call...')}
              {callState === 'CONNECTED' && `Connected • ${formatSec(callSec)}`}
              {callState === 'CONNECTED' && !!audioStatus && (
              <Text style={{ color: audioStatus.includes('⚠️') ? '#FB7185' : '#00D2B8', fontSize: 12, fontWeight: '700', marginTop: 6 }}>{audioStatus}</Text>
            )}
              {callState === 'IDLE' && (bn ? 'অনলাইন অডিও কল' : 'Zoddir Audio Call')}
            </Text>

            <View style={{ height: 60 }} />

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
                <TouchableOpacity onPress={toggleMute} style={[styles.smallCtrlBtn, isMuted && { backgroundColor: '#E11D48' }]}>
                  <Ionicons name={isMuted ? 'mic-off' : 'mic'} size={24} color="#FFFFFF" />
                  <Text style={styles.smallCtrlTxt}>{isMuted ? 'Muted' : 'Mute'}</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={endCall} style={[styles.callCircleBtn, { backgroundColor: '#E11D48', width: 68, height: 68, borderRadius: 34 }]}>
                  <Ionicons name="call" size={32} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setIsSpeaker(!isSpeaker)} style={[styles.smallCtrlBtn, isSpeaker && { backgroundColor: '#6366F1' }]}>
                  <Ionicons name="volume-high" size={24} color="#FFFFFF" />
                  <Text style={styles.smallCtrlTxt}>{isSpeaker ? 'Speaker' : 'Earpiece'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          /* 2. IN-APP CHAT SCREEN */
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
                        <Text style={[styles.msgText, isMine ? styles.msgTextMine : styles.msgTextPeer]}>{item.content}</Text>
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
              <TextInput
                style={styles.chatInput} value={inputText} onChangeText={setInputText}
                placeholder={bn ? 'মেসেজ লিখুন...' : 'Type a message...'}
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
  callPulseHalo: { position: 'absolute', width: 130, height: 130, borderRadius: 65, backgroundColor: 'rgba(99, 102, 241, 0.25)', borderWidth: 2.5 },
  callAvatarCore: { width: 96, height: 96, borderRadius: 48, backgroundColor: '#0F172A', borderWidth: 2.5, borderColor: '#00D2B8', alignItems: 'center', justifyContent: 'center' },
  callPeerName: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', marginTop: 4 },
  ratingBadge: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 4, borderRadius: 12, marginTop: 6 },
  ratingTxt: { color: '#FACC15', fontWeight: '800', fontSize: 12 },
  callStatusTxt: { color: '#A3E635', fontSize: 16, fontWeight: '800', marginTop: 18 },
  startCallBigBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: '#6366F1', paddingHorizontal: 32, paddingVertical: 16, borderRadius: 24, elevation: 6 },
  startCallBigTxt: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  incomingBtnRow: { flexDirection: 'row', gap: 48, alignItems: 'center' },
  callCircleBtn: { width: 62, height: 62, borderRadius: 31, alignItems: 'center', justifyContent: 'center', elevation: 6 },
  callBtnSubTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', marginTop: 3 },
  inCallControlsRow: { flexDirection: 'row', alignItems: 'center', gap: 28 },
  smallCtrlBtn: { width: 54, height: 54, borderRadius: 27, backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center' },
  smallCtrlTxt: { color: '#CBD5E1', fontSize: 10, fontWeight: '700', marginTop: 4 },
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
  chatInput: { flex: 1, backgroundColor: '#F1F5F9', borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: '#0F172A' },
  sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center' }
});