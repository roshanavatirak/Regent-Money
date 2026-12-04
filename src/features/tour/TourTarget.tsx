// Marks a spot the welcome tour can point at. Wrap the card: <TourTarget id="home.networth">…</TourTarget>

import React, { useEffect, useRef } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import { tourTargets } from './tourStore';
import type { TourTargetId } from './tourSchema';

export const TourTarget: React.FC<{
  id: TourTargetId;
  style?: StyleProp<ViewStyle>;
  /** Side margin inside the wrapper (the card's own margin), so the ring hugs the card. */
  insetX?: number;
  /** Top margin inside the wrapper, left out of the ring the same way. */
  insetTop?: number;
  children: React.ReactNode;
}> = ({ id, style, insetX = 0, insetTop = 0, children }) => {
  const ref = useRef<View>(null);
  useEffect(
    () =>
      tourTargets.register(
        id,
        () =>
          new Promise((resolve) => {
            const v = ref.current;
            if (!v) return resolve(null);
            v.measureInWindow((x, y, width, height) => resolve(width > 0 && height > 0 ? { x: x + insetX, y: y + insetTop, width: width - insetX * 2, height: height - insetTop } : null));
          }),
      ),
    [id, insetX, insetTop],
  );
  return (
    <View ref={ref} collapsable={false} style={style}>
      {children}
    </View>
  );
};
