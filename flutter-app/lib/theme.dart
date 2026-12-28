import 'package:flutter/material.dart';

// Design system matched to the reference reel (28 Dec 2026):
// cream background, pure white big-radius cards, black primary,
// two-tone headlines, pill shapes everywhere.
const kCream = Color(0xFFFAF5EC);
const kInk = Color(0xFF111111);
const kInkSoft = Color(0xFF2B2B2B);
const kGreyText = Color(0xFF9A958C);
const kCardBorder = Color(0xFFF1E9DA);
const kHeartRed = Color(0xFFE5484D);
// Warm accent kept only sparingly (status / highlights).
const kOrange = Color(0xFFF97316);
const kAmber = Color(0xFFF59E0B);
const kCharcoal = kInk;

ThemeData appTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: kInk,
    brightness: Brightness.light,
    primary: kInk,
    secondary: kInkSoft,
    surface: Colors.white,
    onSurface: kInk,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: kCream,
    textTheme: const TextTheme(
      bodyMedium: TextStyle(color: kInk, fontSize: 14),
      bodyLarge: TextStyle(color: kInk, fontSize: 16),
      titleMedium: TextStyle(color: kInk, fontWeight: FontWeight.w700),
    ),
    appBarTheme: const AppBarTheme(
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
      color: Colors.white,
      elevation: 0,
      shadowColor: Colors.transparent,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: const BorderSide(color: kCardBorder),
      ),
      margin: EdgeInsets.zero,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: kInk,
        foregroundColor: Colors.white,
        elevation: 0,
        padding: const EdgeInsets.symmetric(horizontal: 22, vertical: 16),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(999),
        ),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: kInk,
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 13),
        side: const BorderSide(color: Color(0xFFE4DCCB)),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(999),
        ),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 14),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: kInk,
        textStyle: const TextStyle(fontWeight: FontWeight.w700),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: kCream,
      hintStyle: const TextStyle(color: kGreyText, fontSize: 14),
      labelStyle: const TextStyle(color: Color(0xFF6E6A61)),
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
        borderSide: const BorderSide(color: kInk, width: 1.6),
      ),
    ),
    chipTheme: ChipThemeData(
      backgroundColor: Colors.white,
      selectedColor: kInk,
      side: const BorderSide(color: kCardBorder),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
      labelStyle: const TextStyle(fontWeight: FontWeight.w600, color: kInk),
    ),
    switchTheme: SwitchThemeData(
      thumbColor: WidgetStateProperty.all(Colors.white),
      trackColor: WidgetStateProperty.resolveWith(
        (s) => s.contains(WidgetState.selected)
            ? const Color(0xFF16A34A)
            : const Color(0xFFD8D2C4),
      ),
      trackOutlineColor: WidgetStateProperty.all(Colors.transparent),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      titleTextStyle: const TextStyle(
        color: kInk,
        fontSize: 19,
        fontWeight: FontWeight.w800,
      ),
      contentTextStyle: const TextStyle(
        color: Color(0xFF55524B),
        fontSize: 14,
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(32)),
      ),
    ),
    dividerTheme: const DividerThemeData(
      color: Color(0xFFF3ECDD),
      thickness: 1,
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: kInk,
      foregroundColor: Colors.white,
      elevation: 2,
      shape: StadiumBorder(),
    ),
    progressIndicatorTheme: const ProgressIndicatorThemeData(color: kInk),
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

String statusLabel(String status) => switch (status) {
  'placed' => 'New order',
  'accepted' => 'Accepted',
  'preparing' => 'Preparing',
  'ready' => 'Ready',
  'served' => 'Served',
  'billed' => 'Billed',
  'paid' => 'Paid',
  'cancelled' => 'Cancelled',
  _ => status,
};
