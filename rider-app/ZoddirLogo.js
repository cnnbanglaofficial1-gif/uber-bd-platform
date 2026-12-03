import React from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';

export default function ZoddirLogo({ size = 84, isDriver = false }) {
  return (
    <View style={{ alignItems: 'center' }}>
      <Image
        source={require('./assets/icon.png')}
        style={{ width: size, height: size, borderRadius: size * 0.24 }}
        resizeMode="contain"
      />
      <View style={styles.titleRow}>
        <Text style={styles.brandName}>Zoddir</Text>
        {isDriver && <Text style={styles.driverName}>Driver</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'baseline', marginTop: 8, gap: 6 },
  brandName: { fontSize: 28, fontWeight: '900', color: '#FFFFFF', letterSpacing: -0.5 },
  driverName: { fontSize: 22, fontWeight: '800', color: '#00D2B8' }
});