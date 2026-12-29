import 'dart:typed_data';

import 'package:flutter/services.dart';

/// Own platform channels (no third-party native plugins, so the APK can be
/// assembled without Gradle in restricted build environments).
class Platform {
  static const _ch = MethodChannel('tableturn/platform');

  static Future<String?> storageGet(String key) =>
      _ch.invokeMethod<String>('storageGet', {'key': key});
  static Future<void> storageSet(String key, String value) =>
      _ch.invokeMethod('storageSet', {'key': key, 'value': value});
  static Future<void> storageRemove(String key) =>
      _ch.invokeMethod('storageRemove', {'key': key});

  /// Share a PNG image (QR card) via Android share sheet.
  static Future<void> sharePng(Uint8List bytes, String fileName, String text) =>
      _ch.invokeMethod('sharePng', {
        'bytes': bytes,
        'fileName': fileName,
        'text': text,
      });

  /// Pick a photo from gallery; native side downscales to max 1600px and
  /// JPEG-compresses (HD but inside the server's ~520KB data:image cap).
  /// Returns a data:image/jpeg;base64 URL, or null if cancelled.
  static Future<String?> pickImageDataUrl() =>
      _ch.invokeMethod<String>('pickImage');

  /// Print / save a PDF sheet of QR cards. Each card: {label, png bytes}.
  static Future<void> printQrSheet(
    String restaurant,
    List<Map<String, Object>> cards,
  ) => _ch.invokeMethod('printQrSheet', {
    'restaurant': restaurant,
    'cards': cards,
  });
}
