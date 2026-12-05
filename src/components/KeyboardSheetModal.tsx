// src/components/KeyboardSheetModal.tsx
//
// The one way to build a pop-up (bottom sheet or centred dialog) that has a text field.
//
// Why: a React Native <Modal> is its own Android window. This app draws edge to edge and
// react-native-keyboard-controller owns keyboard insets, so Android never shrinks that window
// when the keyboard opens: a sheet pinned to the bottom stays where it is and the keyboard
// covers its fields. The fix needs all three parts below, every time:
//   1. statusBarTranslucent + navigationBarTranslucent on the Modal, so keyboard-controller can
//      measure the keyboard inside the modal's window on Android;
//   2. KeyboardAvoidingView from react-native-keyboard-controller;
//   3. behavior="padding" on every platform (never `Platform.OS === 'ios' ? 'padding' : undefined`,
//      which turns it off on Android, where the window is not resized for us).
// Full screens use <KeyboardScreen> instead. scripts/check-keyboard-safety.mjs enforces this.

import React from 'react';
import { Modal, Pressable, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';

export interface KeyboardSheetModalProps {
  visible: boolean;
  /** Back button and backdrop tap. Ignored by the backdrop while `dismissable` is false. */
  onClose: () => void;
  children: React.ReactNode;
  /** 'bottom' for sheets, 'center' for dialogs. */
  align?: 'bottom' | 'center';
  animationType?: 'slide' | 'fade' | 'none';
  /** False while saving, so a stray tap doesn't close the sheet mid-request. */
  dismissable?: boolean;
  backdropColor?: string;
  /** Extra style for the full-screen backdrop (e.g. padding around a centred dialog). */
  backdropStyle?: StyleProp<ViewStyle>;
  closeLabel?: string;
}

export function KeyboardSheetModal({
  visible,
  onClose,
  children,
  align = 'bottom',
  animationType = 'slide',
  dismissable = true,
  backdropColor = 'rgba(7, 17, 13, 0.55)',
  backdropStyle,
  closeLabel = 'Close',
}: KeyboardSheetModalProps) {
  return (
    <Modal
      visible={visible}
      transparent
      animationType={animationType}
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <KeyboardAvoidingView
        behavior="padding"
        style={[
          s.backdrop,
          { backgroundColor: backdropColor, justifyContent: align === 'bottom' ? 'flex-end' : 'center' },
          backdropStyle,
        ]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => dismissable && onClose()}
          accessibilityRole="button"
          accessibilityLabel={closeLabel}
        />
        {children}
      </KeyboardAvoidingView>
    </Modal>
  );
}

const s = StyleSheet.create({
  backdrop: { flex: 1 },
});

export default KeyboardSheetModal;
