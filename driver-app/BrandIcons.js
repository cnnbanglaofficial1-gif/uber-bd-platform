import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { MaterialCommunityIcons, Ionicons } from '@expo/vector-icons';

export function PaymentLogo({ method, size = 38 }) {
  if (method === 'BANGLA_QR') {
    return (
      <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: '#006A4E', borderWidth: 1.5, borderColor: '#F42A41' }]}>
        <Ionicons name="qr-code" size={size * 0.52} color="#fff" />
        <Text style={styles.tinyTxt}>BanglaQR</Text>
      </View>
    );
  }
  if (method === 'BKASH') {
    return (
      <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: '#E2136E' }]}>
        <MaterialCommunityIcons name="bird" size={size * 0.54} color="#fff" />
        <Text style={styles.tinyTxt}>bKash</Text>
      </View>
    );
  }
  if (method === 'NAGAD') {
    return (
      <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: '#F37021' }]}>
        <MaterialCommunityIcons name="fire" size={size * 0.50} color="#fff" />
        <Text style={styles.tinyTxt}>Nagad</Text>
      </View>
    );
  }
  if (method === 'CARD') {
    return (
      <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: '#1E293B' }]}>
        <Ionicons name="card" size={size * 0.54} color="#A3E635" />
      </View>
    );
  }
  if (method === 'BANK') {
    return (
      <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: '#0F172A' }]}>
        <MaterialCommunityIcons name="bank" size={size * 0.54} color="#00D2B8" />
      </View>
    );
  }
  return (
    <View style={[styles.badge, { width: size, height: size, borderRadius: size * 0.28, backgroundColor: '#16A34A' }]}>
      <Ionicons name="cash" size={size * 0.54} color="#fff" />
    </View>
  );
}

const styles = StyleSheet.create({
  badge: { alignItems: 'center', justifyContent: 'center', elevation: 2 },
  tinyTxt: { color: '#fff', fontSize: 6.5, fontWeight: '900', marginTop: -1, letterSpacing: -0.3 }
});