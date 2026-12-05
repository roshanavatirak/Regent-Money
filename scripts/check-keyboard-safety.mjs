#!/usr/bin/env node
// scripts/check-keyboard-safety.mjs
//
// Stops "the keyboard covers the text field" from coming back. Runs with `npm run lint`.
//
// A React Native <Modal> is its own Android window. This app draws edge to edge and
// react-native-keyboard-controller owns keyboard insets, so Android never shrinks a Modal when
// the keyboard opens. Any pop-up with a text field must therefore handle the keyboard itself.
// See src/components/KeyboardSheetModal.tsx for the full explanation.
//
// Rules (each failure names the file and line):
//   1. A <Modal> that contains a <TextInput> must use KeyboardSheetModal, or KeyboardAvoidingView /
//      KeyboardAwareScrollView / KeyboardScreen from react-native-keyboard-controller.
//   2. A <Modal> that uses KeyboardAvoidingView must set statusBarTranslucent and
//      navigationBarTranslucent, or keyboard-controller can't measure the keyboard on Android.
//   3. No `behavior={Platform.OS === 'ios' ? ... }`: it turns keyboard handling off on Android.
//   4. No KeyboardAvoidingView from 'react-native' (it misreads the keyboard with edge to edge).
//
// A Modal whose text field really can't be covered (for example a search box at the top of a
// drawer) goes in ALLOWED with the reason.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

const ROOT = process.cwd();
const SCAN = ['src', 'App.tsx'];

/** file (posix path) -> why its Modal text field is safe without keyboard handling */
const ALLOWED = {
  'src/components/ChatHistoryDrawer.tsx': 'search field is at the top of the drawer, above the keyboard',
};

const HANDLERS = /<(KeyboardSheetModal|KeyboardAvoidingView|KeyboardAwareScrollView|KeyboardScreen)\b/;

function files(path) {
  const full = join(ROOT, path);
  let st;
  try {
    st = statSync(full);
  } catch {
    return [];
  }
  if (st.isFile()) return /\.(tsx|jsx)$/.test(path) ? [path] : [];
  return readdirSync(full).flatMap((name) =>
    name === 'node_modules' || name.startsWith('.') ? [] : files(join(path, name)),
  );
}

const lineOf = (src, index) => src.slice(0, index).split('\n').length;

const problems = [];
for (const file of SCAN.flatMap(files)) {
  const posix = file.split(sep).join('/');
  // Blank out comments (keeping line numbers) so a mention of <Modal> in a comment isn't scanned.
  // (`://` is skipped so URLs in strings survive.)
  const blank = (text) => text.replace(/[^\n]/g, ' ');
  const src = readFileSync(join(ROOT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, blank)
    .replace(/(^|[^:])(\/\/[^\n]*)/gm, (_, pre, comment) => pre + blank(comment));
  const add = (index, msg) => problems.push(`${posix}:${lineOf(src, index)}  ${msg}`);

  // 3. behavior switched off on Android
  for (const m of src.matchAll(/behavior=\{[^}]*Platform\.OS/g)) {
    add(m.index, `behavior depends on Platform.OS; use behavior="padding" on every platform`);
  }

  // 4. KeyboardAvoidingView from react-native
  for (const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*['"]react-native['"]/g)) {
    if (/\bKeyboardAvoidingView\b/.test(m[1])) {
      add(m.index, `KeyboardAvoidingView from 'react-native'; import it from 'react-native-keyboard-controller'`);
    }
  }

  // 1 and 2. per <Modal> block
  for (const m of src.matchAll(/<Modal\b/g)) {
    const openEnd = src.indexOf('>', m.index);
    const close = src.indexOf('</Modal>', m.index);
    if (openEnd < 0 || close < 0) continue;
    const openTag = src.slice(m.index, openEnd + 1);
    const block = src.slice(m.index, close);
    const hasInput = /<TextInput\b/.test(block);
    const handled = HANDLERS.test(block);

    if (hasInput && !handled && !ALLOWED[posix]) {
      add(m.index, 'Modal has a TextInput but no keyboard handling; wrap it in <KeyboardSheetModal>');
    }
    if (/<KeyboardAvoidingView\b/.test(block)) {
      const missing = ['statusBarTranslucent', 'navigationBarTranslucent'].filter(
        (flag) => !new RegExp(`\\b${flag}\\b`).test(openTag),
      );
      if (missing.length) {
        add(m.index, `Modal with KeyboardAvoidingView needs ${missing.join(' and ')} (or use <KeyboardSheetModal>)`);
      }
    }
  }
}

if (problems.length) {
  console.error(`\nKeyboard safety: ${problems.length} problem(s)\n`);
  for (const p of problems) console.error(`  ${p}`);
  console.error('\nWhy and how to fix: src/components/KeyboardSheetModal.tsx\n');
  process.exit(1);
}
console.log('Keyboard safety: OK');
