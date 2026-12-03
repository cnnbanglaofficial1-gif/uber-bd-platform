import React, { useEffect, useRef } from 'react';
import { View, StyleSheet, Animated, StatusBar, Text, Image } from 'react-native';

export default function SplashScreen({ onFinish, isDriver = false }) {
  const scaleAnim = useRef(new Animated.Value(0.6)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const fadeOutAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.spring(scaleAnim, { toValue: 1, friction: 6, tension: 45, useNativeDriver: true }),
      Animated.timing(opacityAnim, { toValue: 1, duration: 600, useNativeDriver: true })
    ]).start(() => {
      setTimeout(() => {
        Animated.timing(fadeOutAnim, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => {
          onFinish && onFinish();
        });
      }, 1100);
    });
  }, []);

  return (
    <Animated.View style={[styles.container, { opacity: fadeOutAnim }]}>
      <StatusBar barStyle="light-content" backgroundColor="#0F172A" />
      <Animated.View style={{ transform: [{ scale: scaleAnim }], opacity: opacityAnim, alignItems: 'center', paddingHorizontal: 28 }}>
        <Image source={require('./assets/icon.png')} style={styles.logoImg} resizeMode="contain" />
        <Text style={styles.brandTitle}>
          Zoddir{isDriver ? <Text style={{ color: '#00D2B8' }}> Driver</Text> : null}
        </Text>
        <Text style={styles.slogan}>
          {isDriver ? 'DRIVE SMART. EARN ON YOUR TERMS.' : 'MOVE YOUR WAY. ANYTIME. ANYWHERE.'}
        </Text>
      </Animated.View>
      <View style={styles.footer}>
        <Text style={styles.footerTxt}>{isDriver ? 'ZODDIR PARTNER' : 'ZODDIR MOBILITY'}</Text>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    height: '100%',
    backgroundColor: '#0F172A',
    alignItems: 'center',
    justifyContent: 'center'
  },
  logoImg: {
    width: 128,
    height: 128,
    borderRadius: 28
  },
  brandTitle: {
    color: '#FFFFFF',
    fontSize: 32,
    fontWeight: '900',
    letterSpacing: 0.5,
    marginTop: 14
  },
  slogan: {
    color: '#A3E635',
    fontSize: 11.5,
    fontWeight: '800',
    letterSpacing: 1.8,
    marginTop: 8,
    textAlign: 'center'
  },
  footer: {
    position: 'absolute',
    bottom: 34
  },
  footerTxt: {
    color: '#64748b',
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2
  }
});