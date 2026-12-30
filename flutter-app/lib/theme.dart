import 'package:flutter/material.dart';

import 'i18n.dart';
import 'prefs.dart';

// Design system matched to the reference reel (28 Dec 2026):
// cream background, pure white big-radius cards, black primary,
// two-tone headlines, pill shapes everywhere.
// v1.4.0: spacing/size system matching web spacing.css (29 Dec 2026):
// button heights 52 primary / 48 secondary / 44 small, min 12px text,
// 12px gaps between buttons. v1.3.0: dark theme + accent colours. Palette names below are getters
// reading AppPrefs, so every screen flips instantly when settings change.
// Receipt paper stays white/black always (it is paper, not UI).
bool get _dark => AppPrefs.instance.dark;

/// Scaffold / soft-fill background (cream in light).
Color get kCream => _dark ? const Color(0xFF171410) : const Color(0xFFFAF5EC);

/// Card surface.
Color get kCard => _dark ? const Color(0xFF23201A) : Colors.white;

/// Primary foreground (text/icons). NOT a button background — use kAccent.
Color get kInk => _dark ? const Color(0xFFF4EFE3) : const Color(0xFF111111);

Color get kInkSoft => _dark ? const Color(0xFFE3DCCB) : const Color(0xFF2B2B2B);

Color get kGreyText =>
    _dark ? const Color(0xFFA79E8C) : const Color(0xFF9A958C);

Color get kCardBorder =>
    _dark ? const Color(0xFF39342A) : const Color(0xFFF1E9DA);

/// Muted fill for pills / icon discs (cream in light, raised in dark).
Color get kSoft => _dark ? const Color(0xFF2C2820) : const Color(0xFFFAF5EC);

/// Accent: black (default) / orange / green / blue. In dark mode the
/// "black" accent becomes cream so buttons stay visible.
Color get kAccent => switch (AppPrefs.instance.accent) {
      AccentChoice.black =>
        _dark ? const Color(0xFFF4EFE3) : const Color(0xFF111111),
      AccentChoice.orange => const Color(0xFFF97316),
      AccentChoice.green => const Color(0xFF16A34A),
      AccentChoice.blue => const Color(0xFF2563EB),
    };

/// Foreground that stays readable on kAccent.
Color get kOnAccent => AppPrefs.instance.accent == AccentChoice.black && _dark
    ? const Color(0xFF171410)
    : Colors.white;

const kHeartRed = Color(0xFFE5484D);
// Warm accent kept only sparingly (status / highlights).
const kOrange = Color(0xFFF97316);
const kAmber = Color(0xFFF59E0B);

ThemeData appTheme() {
  final dark = _dark;
  final scheme = ColorScheme.fromSeed(
    seedColor: kAccent,
    brightness: dark ? Brightness.dark : Brightness.light,
    primary: kAccent,
    onPrimary: kOnAccent,
    secondary: kInkSoft,
    surface: kCard,
    onSurface: kInk,
  );
  return ThemeData(
    useMaterial3: true,
    brightness: dark ? Brightness.dark : Brightness.light,
    colorScheme: scheme,
    scaffoldBackgroundColor: kCream,
    textTheme: TextTheme(
      bodyMedium: TextStyle(color: kInk, fontSize: 15),
      bodySmall: TextStyle(color: kGreyText, fontSize: 13),
      labelSmall: TextStyle(color: kGreyText, fontSize: 12),
      bodyLarge: TextStyle(color: kInk, fontSize: 16),
      titleMedium: TextStyle(color: kInk, fontWeight: FontWeight.w700),
    ),
    appBarTheme: AppBarTheme(
      backgroundColor: kCream,
      foregroundColor: kInk,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w800,
        color: kInk,
        letterSpacing: -0.3,
      ),
    ),
    cardTheme: CardThemeData(
      color: kCard,
      elevation: 0,
      shadowColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: BorderSide(color: kCardBorder),
      ),
      margin: EdgeInsets.zero,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: kAccent,
        foregroundColor: kOnAccent,
        elevation: 0,
        minimumSize: const Size(0, 52),
        padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: kInk,
        minimumSize: const Size(0, 48),
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 12),
        side: BorderSide(color: kCardBorder),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: kInk,
        minimumSize: const Size(44, 44),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: kSoft,
      hintStyle: TextStyle(color: kGreyText, fontSize: 14),
      labelStyle: TextStyle(color: kGreyText),
      contentPadding: const EdgeInsets.symmetric(horizontal: 20, vertical: 16),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(999),
        borderSide: BorderSide.none,
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(999),
        borderSide: BorderSide.none,
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(999),
        borderSide: BorderSide(color: kAccent, width: 1.6),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: kCard,
      selectedColor: kAccent,
      side: BorderSide(color: kCardBorder),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
      labelStyle: TextStyle(fontWeight: FontWeight.w600, color: kInk),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.all(Colors.white),
      trackColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected)
            ? const Color(0xFF16A34A)
            : (dark ? const Color(0xFF4A4436) : const Color(0xFFD8D2C4)),
      ),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: kCard,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      titleTextStyle: TextStyle(
        color: kInk,
        fontSize: 19,
        fontWeight: FontWeight.w800,
      ),
      contentTextStyle: TextStyle(color: kGreyText, fontSize: 14),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: kCard,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(32)),
      ),
    ),
    dividerTheme: DividerThemeData(color: kCardBorder, thickness: 1),
    floatingActionButtonTheme: FloatingActionButtonThemeData(
      backgroundColor: kAccent,
      foregroundColor: kOnAccent,
      elevation: 2,
      shape: const StadiumBorder(),
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: kAccent),
    datePickerTheme: DatePickerThemeData(
      backgroundColor: kCard,
      headerBackgroundColor: kAccent,
      headerForegroundColor: kOnAccent,
    ),
  );
}

Color statusColor(String status) => switch (status) {
      'placed' => const Color(0xFFDC2626),
      'accepted' => const Color(0xFFEA580C),
      'preparing' => kAmber,
      'ready' => const Color(0xFF16A34A),
      'served' => const Color(0xFF2563EB),
      'billed' => const Color(0xFF7C3AED),
      'paid' => const Color(0xFF16A34A),
      'cancelled' => Colors.grey,
      _ => Colors.grey,
    };

String statusLabel(String status) => L.status(status);
