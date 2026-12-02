import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, StatusBar, Text } from 'react-native';
import ZoddirLogo from './ZoddirLogo';

export default function SplashScreen({ onFinish, isDriver = false }) {
  const scaleAnim = useRef(new Animated.Value(0.3)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const fadeOutAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, {
        toValue: 1,
        friction: 5,
        tension: 40,
        useNativeDriver: true,
      }),
      Animated.timing(opacityAnim, {
        toValue: 1,
        duration: 700,
        useNativeDriver: true,
      }),
    ]).start(() => {
      setTimeout(() => {
        Animated.timing(fadeOutAnim, {
          toValue: 0,
          duration: 400,
          useNativeDriver: true,
        }).start(() => {
          onFinish();
        });
      }, 1200);
    });
  }, []);

  return (
    <Animated.View style={[styles.container, { opacity: fadeOutAnim }]}>
      <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
      <Animated.View style={{ transform: [{ scale: scaleAnim }], opacity: opacityAnim, alignItems: 'center' }}>
        <ZoddirLogo size={110} />
        <Text style={styles.tagline}>
          {isDriver ? 'DRIVER PARTNER PLATFORM' : 'SMART RIDESHARE BANGLADESH'}
        </Text>
      </Animated.View>
      <View style={styles.footer}>
        <Text style={{ color: '#64748b', fontSize: 11, fontWeight: '700', letterSpacing: 1 }}>ZODDIR TECH BD</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 99999,
  },
  tagline: {
    color: '#A3E635',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 2,
    marginTop: 14,
  },
  footer: {
    position: 'absolute',
    bottom: 30,
  }
});