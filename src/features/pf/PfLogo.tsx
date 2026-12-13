import React from 'react';
import { Image, View } from 'react-native';

const EPFO = require('../../../assets/Banks logo/epfo.png');

/** The EPFO logo in a white circle (the image has a white background), for the PF account. */
export const PfLogo = ({ size = 30 }: { size?: number }) => (
  <View
    style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }}
    accessibilityLabel="EPFO"
  >
    <Image source={EPFO} style={{ width: size * 0.9, height: size * 0.9 }} resizeMode="contain" />
  </View>
);
