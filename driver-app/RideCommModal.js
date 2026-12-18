import React, { useState, useEffect, useRef } from 'react';
import {
  Modal, View, Text, TouchableOpacity, TextInput, FlatList,
  ActivityIndicator, Alert, StyleSheet, KeyboardAvoidingView, Platform, Animated
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import axios from 'axios';

export default function RideCommModal({
  visible, mode = 'CHAT', // 'CHAT' | 'CALL'
  onClose, rideId, role, // 'RIDER' | 'DRIVER'
  peerName, peerAvatar, peerPhone, peerRating = '5.0',
  token, API, socket, lang = 'bn'
}) {
  const bn = lang === 'bn';
  const [activeTab, setActiveTab] = useState(mode); // 'CHAT' | 'CALL'
  const [messages, setMessages] = useState([]);
  const [inputText, setInputText] = useState('');
  const [loading, setLoading] = useState(false);
  const [callState, setCallState] = useState('IDLE'); // 'IDLE' | 'DIALING' | 'INCOMING' | 'CONNECTED'
  const [callSec, setCallSec] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeaker, setIsSpeaker] = useState(false);

  const pulseAnim = useRef(new Animated.Value(1)).current;
  const flatListRef = useRef(null);
  const timerRef = useRef(null);

  useEffect(() => {
    setActiveTab(mode);
  }, [mode, visible]);

  // Call timer and pulse effect
  useEffect(() => {
    if (callState === 'DIALING' || callState === 'INCOMING') {
      const loop = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, { toValue: 1.25, duration: 800, useNativeDriver: true }),
          Animated.timing(pulseAnim, { toValue: 1, duration: 800, useNativeDriver: true })
        ])
      );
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

  // Fetch initial chat history
  const loadChat = async () => {
    if (!rideId || !token) return;
    try {
      setLoading(true);
      const res = await axios.get(`${API}/api/rides/${rideId}/chat`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      setMessages(res.data?.messages || []);
    } catch {} finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (visible && activeTab === 'CHAT') {
      loadChat();
    }
  }, [visible, activeTab, rideId]);

  // Socket listeners for real-time messages & call
  useEffect(() => {
    if (!socket) return;
    const onMsg = (msg) => {
      if (Number(msg.ride_id) === Number(rideId)) {
        setMessages(prev => [...prev.filter(m => m.id !== msg.id), msg]);
        setTimeout(() => flatListRef.current?.scrollToEnd?.({ animated: true }), 150);
      }
    };
    const onCallIncoming = (d) => {
      if (Number(d.rideId) === Number(rideId)) {
        setCallState('INCOMING');
        setActiveTab('CALL');
      }
    };
    const onCallAnswered = (d) => {
      if (Number(d.rideId) === Number(rideId)) {
        setCallState('CONNECTED');
      }
    };
    const onCallEnded = (d) => {
      if (Number(d.rideId) === Number(rideId)) {
        setCallState('IDLE');
        if (activeTab === 'CALL') onClose();
      }
    };

    socket.on('ride_chat_message', onMsg);
    socket.on('online_call_incoming', onCallIncoming);
    socket.on('online_call_answered', onCallAnswered);
    socket.on('online_call_ended', onCallEnded);

    return () => {
      socket.off('ride_chat_message', onMsg);
      socket.off('online_call_incoming', onCallIncoming);
      socket.off('online_call_answered', onCallAnswered);
      socket.off('online_call_ended', onCallEnded);
    };
  }, [socket, rideId, activeTab]);

  const sendMessage = async (txt) => {
    const content = (txt || inputText).trim();
    if (!content) return;
    setInputText('');
    try {
      await axios.post(
        `${API}/api/rides/${rideId}/chat`,
        { msg_type: 'TEXT', content },
        { headers: { Authorization: `Bearer ${token}` } }
      );
    } catch (e) {
      Alert.alert('Error', e.response?.data?.error || 'Message not sent');
    }
  };

  const startOnlineCall = () => {
    setCallState('DIALING');
    socket?.emit('online_call_ring', {
      rideId,
      fromRole: role,
      toRole: role === 'RIDER' ? 'DRIVER' : 'RIDER',
      fromName: role === 'RIDER' ? 'Rider' : 'Driver',
      avatar: peerAvatar
    });
  };

  const acceptCall = () => {
    setCallState('CONNECTED');
    socket?.emit('online_call_answer', {
      rideId,
      toRole: role === 'RIDER' ? 'DRIVER' : 'RIDER'
    });
  };

  const endCall = () => {
    setCallState('IDLE');
    socket?.emit('online_call_end', {
      rideId,
      toRole: role === 'RIDER' ? 'DRIVER' : 'RIDER'
    });
    if (activeTab === 'CALL') onClose();
  };

  const quickReplies = role === 'RIDER' ? [
    'আমি পিকআপ পয়েন্টে দাঁড়িয়ে আছি',
    'গাড়ি কতদূর আসল?',
    'আমি কালো শার্ট পরে আছি',
    'থ্যাংক ইউ ভাই'
  ] : [
    'আমি ২ মিনিটে আসছি',
    'রাস্তায় একটু জ্যাম আছে',
    'আমি লোকেশনে পৌঁছে গেছি',
    'ওকে ভাইয়া'
  ];

  const formatSec = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${m.toString().padStart(2, '0')}:${sec.toString().padStart(2, '0')}`;
  };
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        {/* Top Header Bar */}
        <View style={styles.header}>
          <TouchableOpacity onPress={onClose} style={styles.closeBtn}>
            <Ionicons name="close" size={24} color="#0F172A" />
          </TouchableOpacity>

          {/* Mode Switcher Pills */}
          <View style={styles.tabPillWrap}>
            <TouchableOpacity
              onPress={() => setActiveTab('CHAT')}
              style={[styles.tabPill, activeTab === 'CHAT' && styles.tabPillActive]}
            >
              <Ionicons
                name="chatbubble-ellipses"
                size={16}
                color={activeTab === 'CHAT' ? '#FFFFFF' : '#64748B'}
              />
              <Text style={[styles.tabPillTxt, activeTab === 'CHAT' && styles.tabPillTxtActive]}>
                {bn ? 'চ্যাট' : 'Chat'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={() => {
                setActiveTab('CALL');
                if (callState === 'IDLE') startOnlineCall();
              }}
              style={[
                styles.tabPill,
                activeTab === 'CALL' && { backgroundColor: '#6366F1' }
              ]}
            >
              <Ionicons
                name="call"
                size={16}
                color={activeTab === 'CALL' ? '#FFFFFF' : '#64748B'}
              />
              <Text
                style={[
                  styles.tabPillTxt,
                  activeTab === 'CALL' && { color: '#FFFFFF', fontWeight: '900' }
                ]}
              >
                {bn ? 'ফ্রি কল' : 'Free Call'}
              </Text>
            </TouchableOpacity>
          </View>
          <View style={{ width: 40 }} />
        </View>

        {/* 1. FREE ONLINE CALL SCREEN */}
        {activeTab === 'CALL' ? (
          <View style={styles.callContainer}>
            <View style={styles.callAvatarWrap}>
              <Animated.View
                style={[
                  styles.callPulseHalo,
                  {
                    transform: [{ scale: pulseAnim }],
                    opacity: callState === 'CONNECTED' ? 0.3 : 0.65
                  }
                ]}
              />
              <View style={styles.callAvatarCore}>
                <Ionicons name="person" size={54} color="#00D2B8" />
              </View>
            </View>

            <Text style={styles.callPeerName}>{peerName || 'User'}</Text>
            <View style={styles.ratingBadge}>
              <Ionicons name="star" size={12} color="#FACC15" />
              <Text style={styles.ratingTxt}>{peerRating}</Text>
            </View>

            <Text style={styles.callStatusTxt}>
              {callState === 'DIALING' && (bn ? 'কল হচ্ছে... (Ringing)' : 'Ringing...')}
              {callState === 'INCOMING' && (bn ? 'ইনকামিং ফ্রি ইন্টারনেট কল...' : 'Incoming Free Internet Call...')}
              {callState === 'CONNECTED' && (bn ? `কথা চলছে • ${formatSec(callSec)}` : `Connected • ${formatSec(callSec)}`)}
              {callState === 'IDLE' && (bn ? 'ফ্রি ইন্টারনেট অডিও কল' : 'Free Internet Voice Call')}
            </Text>
            <Text style={styles.callFreeNote}>
              {bn ? '১০০% ফ্রি • কোনো সিমের ব্যালেন্স কাটবে না' : '100% Free • No SIM balance required'}
            </Text>

            {/* Call Action Controls */}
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
                <Text style={styles.startCallBigTxt}>{bn ? 'কল শুরু করুন (ফ্রি)' : 'Start Free Call'}</Text>
              </TouchableOpacity>
            ) : (
              <View style={styles.inCallControlsRow}>
                <TouchableOpacity
                  onPress={() => setIsMuted(!isMuted)}
                  style={[styles.smallCtrlBtn, isMuted && { backgroundColor: '#E11D48' }]}
                >
                  <Ionicons name={isMuted ? 'mic-off' : 'mic'} size={22} color="#FFFFFF" />
                  <Text style={styles.smallCtrlTxt}>{isMuted ? 'Muted' : 'Mute'}</Text>
                </TouchableOpacity>

                <TouchableOpacity onPress={endCall} style={[styles.callCircleBtn, { backgroundColor: '#E11D48', width: 68, height: 68, borderRadius: 34 }]}>
                  <Ionicons name="call" size={32} color="#FFFFFF" style={{ transform: [{ rotate: '135deg' }] }} />
                </TouchableOpacity>

                <TouchableOpacity
                  onPress={() => setIsSpeaker(!isSpeaker)}
                  style={[styles.smallCtrlBtn, isSpeaker && { backgroundColor: '#6366F1' }]}
                >
                  <Ionicons name={isSpeaker ? 'volume-high' : 'volume-medium'} size={22} color="#FFFFFF" />
                  <Text style={styles.smallCtrlTxt}>{isSpeaker ? 'Speaker' : 'Earpiece'}</Text>
                </TouchableOpacity>
              </View>
            )}
          </View>
        ) : (
          /* 2. IN-APP CHAT SCREEN */
          <View style={styles.chatContainer}>
            {loading ? (
              <View style={{ flex: 1, justifyContent: 'center' }}>
                <ActivityIndicator size="small" color="#00D2B8" />
              </View>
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
                        <Text style={[styles.msgText, isMine ? styles.msgTextMine : styles.msgTextPeer]}>
                          {item.content}
                        </Text>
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
                    <Text style={{ color: '#94A3B8', marginTop: 8, fontSize: 13, fontWeight: '700' }}>
                      {bn ? 'এখনই লাইভ মেসেজ পাঠান' : 'No messages yet. Send a message!'}
                    </Text>
                  </View>
                }
              />
            )}

            {/* Quick Replies Horizontal Chips */}
            <View style={styles.chipsWrap}>
              <FlatList
                horizontal
                showsHorizontalScrollIndicator={false}
                data={quickReplies}
                keyExtractor={(item) => item}
                renderItem={({ item }) => (
                  <TouchableOpacity onPress={() => sendMessage(item)} style={styles.chipBtn}>
                    <Text style={styles.chipTxt}>{item}</Text>
                  </TouchableOpacity>
                )}
                contentContainerStyle={{ paddingHorizontal: 12, gap: 8 }}
              />
            </View>

            {/* Message Input Bottom Bar */}
            <View style={styles.inputBar}>
              <TextInput
                style={styles.chatInput}
                value={inputText}
                onChangeText={setInputText}
                placeholder={bn ? 'মেসেজ লিখুন...' : 'Type a message...'}
                placeholderTextColor="#94A3B8"
              />
              <TouchableOpacity
                onPress={() => sendMessage()}
                style={[styles.sendBtn, !inputText.trim() && { backgroundColor: '#E2E8F0' }]}
                disabled={!inputText.trim()}
              >
                <Ionicons
                  name="arrow-up"
                  size={20}
                  color={inputText.trim() ? '#FFFFFF' : '#94A3B8'}
                />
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
  header: {
    paddingTop: Platform.OS === 'ios' ? 50 : 38,
    paddingBottom: 12, paddingHorizontal: 16,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: '#FFFFFF', borderBottomWidth: 1, borderBottomColor: '#E2E8F0'
  },
  closeBtn: {
    width: 40, height: 40, borderRadius: 20,
    backgroundColor: '#F1F5F9', alignItems: 'center', justifyContent: 'center'
  },
  tabPillWrap: {
    flexDirection: 'row', backgroundColor: '#F1F5F9',
    borderRadius: 22, padding: 3, gap: 4
  },
  tabPill: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    paddingHorizontal: 14, paddingVertical: 8, borderRadius: 18
  },
  tabPillActive: { backgroundColor: '#0F172A' },
  tabPillTxt: { fontSize: 13, fontWeight: '700', color: '#64748B' },
  tabPillTxtActive: { color: '#FFFFFF', fontWeight: '900' },

  // Call Screen Styles
  callContainer: {
    flex: 1, alignItems: 'center', justifyContent: 'center',
    padding: 24, backgroundColor: '#0B0F17'
  },
  callAvatarWrap: {
    width: 130, height: 130, alignItems: 'center',
    justifyContent: 'center', marginBottom: 20
  },
  callPulseHalo: {
    position: 'absolute', width: 130, height: 130,
    borderRadius: 65, backgroundColor: 'rgba(99, 102, 241, 0.25)',
    borderWidth: 2, borderColor: '#6366F1'
  },
  callAvatarCore: {
    width: 96, height: 96, borderRadius: 48,
    backgroundColor: '#0F172A', borderWidth: 2.5, borderColor: '#00D2B8',
    alignItems: 'center', justifyContent: 'center'
  },
  callPeerName: { color: '#FFFFFF', fontSize: 24, fontWeight: '900', marginTop: 4 },
  ratingBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    backgroundColor: '#1E293B', paddingHorizontal: 10, paddingVertical: 4,
    borderRadius: 12, marginTop: 6
  },
  ratingTxt: { color: '#FACC15', fontWeight: '800', fontSize: 12 },
  callStatusTxt: { color: '#A3E635', fontSize: 16, fontWeight: '800', marginTop: 18 },
  callFreeNote: { color: '#94A3B8', fontSize: 12, marginTop: 4, marginBottom: 40 },
  startCallBigBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    backgroundColor: '#6366F1', paddingHorizontal: 32, paddingVertical: 16,
    borderRadius: 24, elevation: 6
  },
  startCallBigTxt: { color: '#FFFFFF', fontSize: 16, fontWeight: '900' },
  incomingBtnRow: { flexDirection: 'row', gap: 48, alignItems: 'center' },
  callCircleBtn: {
    width: 62, height: 62, borderRadius: 31,
    alignItems: 'center', justifyContent: 'center', elevation: 6
  },
  callBtnSubTxt: { color: '#FFFFFF', fontSize: 11, fontWeight: '800', marginTop: 3 },
  inCallControlsRow: { flexDirection: 'row', alignItems: 'center', gap: 28 },
  smallCtrlBtn: {
    width: 54, height: 54, borderRadius: 27,
    backgroundColor: '#1E293B', alignItems: 'center', justifyContent: 'center'
  },
  smallCtrlTxt: { color: '#CBD5E1', fontSize: 10, fontWeight: '700', marginTop: 2 },

  // Chat Screen Styles
  chatContainer: { flex: 1, backgroundColor: '#F8FAFC' },
  msgRow: { flexDirection: 'row', marginBottom: 10 },
  msgBubble: { maxWidth: '78%', padding: 12, borderRadius: 18 },
  msgBubbleMine: {
    backgroundColor: '#0F172A',
    borderBottomRightRadius: 4, marginLeft: 'auto'
  },
  msgBubblePeer: {
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4, borderWidth: 1, borderColor: '#E2E8F0'
  },
  msgText: { fontSize: 14, lineHeight: 20 },
  msgTextMine: { color: '#FFFFFF' },
  msgTextPeer: { color: '#0F172A' },
  msgTime: { fontSize: 10, marginTop: 4, alignSelf: 'flex-end' },
  chipsWrap: { paddingVertical: 8, backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E2E8F0' },
  chipBtn: {
    backgroundColor: '#F1F5F9', borderWidth: 1, borderColor: '#CBD5E1',
    paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16
  },
  chipTxt: { color: '#0F172A', fontSize: 12, fontWeight: '700' },
  inputBar: {
    flexDirection: 'row', alignItems: 'center', padding: 10,
    backgroundColor: '#FFFFFF', borderTopWidth: 1, borderTopColor: '#E2E8F0', gap: 8
  },
  chatInput: {
    flex: 1, backgroundColor: '#F1F5F9', borderRadius: 22,
    paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: '#0F172A'
  },
  sendBtn: {
    width: 42, height: 42, borderRadius: 21,
    backgroundColor: '#0F172A', alignItems: 'center', justifyContent: 'center'
  }
});