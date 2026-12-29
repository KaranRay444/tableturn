import 'package:flutter/foundation.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Device preferences (v1.3.0): theme, accent, sound, vibration, text size.
/// Persisted with shared_preferences; session/language stay in the existing
/// platform storage. Every change notifies instantly (no restart).
enum AccentChoice { black, orange, green, blue }

class AppPrefs {
  static final AppPrefs instance = AppPrefs._();
  AppPrefs._();

  final ValueNotifier<int> tick = ValueNotifier(0);

  bool dark = false; // cream light is the default (reel look)
  AccentChoice accent = AccentChoice.black;
  bool sound = true;
  bool vibration = true;
  double textScale = 1.0; // 0.9 small / 1.0 normal / 1.15 large

  SharedPreferences? _sp;

  Future<void> load() async {
    try {
      _sp = await SharedPreferences.getInstance();
      dark = _sp!.getBool('pref_dark') ?? false;
      accent = switch (_sp!.getString('pref_accent')) {
        'orange' => AccentChoice.orange,
        'green' => AccentChoice.green,
        'blue' => AccentChoice.blue,
        _ => AccentChoice.black,
      };
      sound = _sp!.getBool('pref_sound') ?? true;
      vibration = _sp!.getBool('pref_vibration') ?? true;
      textScale = _sp!.getDouble('pref_text_scale') ?? 1.0;
    } catch (_) {
      // Defaults stay; preferences are never worth crashing the app for.
    }
    tick.value++;
  }

  Future<void> setDark(bool v) async {
    dark = v;
    tick.value++;
    await _sp?.setBool('pref_dark', v);
  }

  Future<void> setAccent(AccentChoice v) async {
    accent = v;
    tick.value++;
    await _sp?.setString('pref_accent', v.name);
  }

  Future<void> setSound(bool v) async {
    sound = v;
    tick.value++;
    await _sp?.setBool('pref_sound', v);
  }

  Future<void> setVibration(bool v) async {
    vibration = v;
    tick.value++;
    await _sp?.setBool('pref_vibration', v);
  }

  Future<void> setTextScale(double v) async {
    textScale = v;
    tick.value++;
    await _sp?.setDouble('pref_text_scale', v);
  }
}
