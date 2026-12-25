import 'package:flutter/material.dart';

const kOrange = Color(0xFFF97316);
const kAmber = Color(0xFFF59E0B);
const kCharcoal = Color(0xFF1C1917);
const kCream = Color(0xFFFFFBF5);

ThemeData appTheme() {
  final scheme = ColorScheme.fromSeed(
    seedColor: kOrange,
    brightness: Brightness.light,
    primary: kOrange,
    secondary: kAmber,
    surface: Colors.white,
  );
  return ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: kCream,
    appBarTheme: const AppBarTheme(
      backgroundColor: kCharcoal,
      foregroundColor: Colors.white,
      elevation: 0,
      centerTitle: false,
      titleTextStyle: TextStyle(
        fontSize: 20,
        fontWeight: FontWeight.w800,
        color: Colors.white,
        letterSpacing: 0.2,
      ),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 1.5,
      shadowColor: Colors.black.withValues(alpha: 0.08),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(18)),
      margin: EdgeInsets.zero,
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: kOrange,
        foregroundColor: Colors.white,
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        textStyle: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15),
      ),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: Colors.grey.shade300),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: BorderSide(color: Colors.grey.shade300),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(14),
        borderSide: const BorderSide(color: kOrange, width: 2),
      ),
    ),
    navigationBarTheme: NavigationBarThemeData(
      backgroundColor: Colors.white,
      indicatorColor: kOrange.withValues(alpha: 0.15),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) => TextStyle(
          fontSize: 12,
          fontWeight: s.contains(WidgetState.selected)
              ? FontWeight.w800
              : FontWeight.w500,
          color: s.contains(WidgetState.selected)
              ? kOrange
              : Colors.grey.shade700,
        ),
      ),
    ),
    chipTheme: ChipThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      side: BorderSide.none,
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
