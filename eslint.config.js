// https://docs.expo.dev/guides/using-eslint/
const { defineConfig } = require('eslint/config');
const expoConfig = require('eslint-config-expo/flat');

module.exports = defineConfig([
  expoConfig,
  {
    ignores: ['dist/*'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'react-native',
              importNames: ['KeyboardAvoidingView'],
              message:
                "Screens: <KeyboardScreen>. Pop-ups with a text field: <KeyboardSheetModal>. Otherwise KeyboardAvoidingView from 'react-native-keyboard-controller' with behavior=\"padding\". See scripts/check-keyboard-safety.mjs.",
            },
            {
              name: 'react-native',
              importNames: ['Switch'],
              message: 'Every on/off toggle is <ToggleSquash> from src/components/ToggleSquash.tsx.',
            },
          ],
        },
      ],
    },
  },
]);
