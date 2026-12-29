import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'platform.dart';

import 'package:socket_io_client/socket_io_client.dart' as io;

import 'i18n.dart';
import 'models.dart';

class ApiException implements Exception {
  final String message;
  final int? status;
  ApiException(this.message, [this.status]);
  @override
  String toString() => message;
}

class Api {
  static final Api instance = Api._();
  Api._();

  static const defaultBase = 'https://tableturn.karanrajbhar.in';
  String baseUrl = defaultBase;
  String? token;
  Staff? staff;
  String restaurantName = 'Restaurant';
  // Live restaurant state, refreshed by tables() (Batch A fields).
  bool pinModeEnabled = false;
  bool isOpen = true;
  String? openingHoursNote;
  Map<String, bool> paymentMethods = {'upi': false, 'cash': true, 'card': true};
  Map<String, dynamic>? subscription;
  final ValueNotifier<bool> online = ValueNotifier(true);
  final ValueNotifier<int> liveTick = ValueNotifier(0);
  io.Socket? _socket;

  Future<void> load() async {
    baseUrl = await Platform.storageGet('baseUrl') ?? defaultBase;
    token = await Platform.storageGet('token');
    final s = await Platform.storageGet('staff');
    if (s != null) {
      try {
        staff = Staff.fromJson(jsonDecode(s) as Map<String, dynamic>);
      } catch (_) {}
    }
    restaurantName =
        await Platform.storageGet('restaurantName') ?? 'Restaurant';
  }

  Future<void> setBaseUrl(String url) async {
    baseUrl = url.replaceAll(RegExp(r'/+$'), '');
    await Platform.storageSet('baseUrl', baseUrl);
  }

  bool get loggedIn => token != null && staff != null;

  Future<dynamic> _req(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool auth = true,
  }) async {
    final uri = Uri.parse('$baseUrl$path');
    final headers = {'Content-Type': 'application/json'};
    if (auth && token != null) headers['Authorization'] = 'Bearer $token';
    http.Response res;
    try {
      final payload = body == null ? null : jsonEncode(body);
      res = switch (method) {
        'GET' =>
          await http
              .get(uri, headers: headers)
              .timeout(const Duration(seconds: 45)),
        'POST' =>
          await http
              .post(uri, headers: headers, body: payload)
              .timeout(const Duration(seconds: 45)),
        'PATCH' =>
          await http
              .patch(uri, headers: headers, body: payload)
              .timeout(Duration(seconds: 45)),
        _ => throw ApiException('Bad method'),
      };
      online.value = true;
    } on TimeoutException {
      online.value = false;
      throw ApiException(L.t('errSlow'));
    } catch (e) {
      if (e is ApiException) rethrow;
      online.value = false;
      throw ApiException(L.t('errNetwork'));
    }
    dynamic data;
    try {
      data = res.body.isEmpty ? null : jsonDecode(res.body);
    } catch (_) {
      data = null;
    }
    if (res.statusCode >= 200 && res.statusCode < 300) return data;
    String msg = 'Request failed (${res.statusCode})';
    if (data is Map && data['error'] is Map) {
      msg = (data['error']['message'] as String?) ?? msg;
    }
    if (res.statusCode == 401 && auth) {
      await logout(notify: false);
      throw ApiException(L.t('errSession'), 401);
    }
    throw ApiException(msg, res.statusCode);
  }

  Future<Staff> login(String email, String password) async {
    final data = await _req(
      'POST',
      '/staff/auth/login',
      body: {'email': email.trim(), 'password': password},
      auth: false,
    );
    token = data['token'] as String;
    staff = Staff.fromJson(data['staff'] as Map<String, dynamic>);
    await Platform.storageSet('token', token!);
    await Platform.storageSet('staff', jsonEncode(data['staff']));
    connectSocket();
    return staff!;
  }

  Future<void> logout({bool notify = true}) async {
    token = null;
    staff = null;
    _socket?.dispose();
    _socket = null;
    await Platform.storageRemove('token');
    await Platform.storageRemove('staff');
    if (notify) liveTick.value++;
  }

  void connectSocket() {
    if (token == null) return;
    _socket?.dispose();
    _socket = io.io(
      baseUrl,
      io.OptionBuilder()
          .setTransports(['websocket', 'polling'])
          .setAuth({'token': token})
          .enableReconnection()
          .build(),
    );
    for (final ev in [
      'order:created',
      'order:updated',
      'bill:created',
      'bill:paid',
      'session:opened',
      'session:closed',
      'payment:claimed',
      'payment:claim-rejected',
      'payment:auto-confirmed',
      'payment:sms-evidence',
      'payment:updated',
      'bill:requested',
      'device:join-request',
      'waiter:called',
      'restaurant:status',
      'device:approved',
    ]) {
      _socket!.on(ev, (_) => liveTick.value++);
    }
    _socket!.onConnect((_) => online.value = true);
    _socket!.onDisconnect((_) {});
  }

  Future<List<DiningTable>> tables() async {
    final data = await _req('GET', '/staff/tables');
    restaurantName = (data['restaurantName'] as String?) ?? restaurantName;
    pinModeEnabled = data['pinModeEnabled'] as bool? ?? pinModeEnabled;
    isOpen = data['isOpen'] as bool? ?? isOpen;
    openingHoursNote = data['openingHoursNote'] as String?;
    final pm = data['paymentMethods'];
    if (pm is Map) {
      paymentMethods = {
        'upi': pm['upi'] == true,
        'cash': pm['cash'] != false,
        'card': pm['card'] != false,
      };
    }
    await Platform.storageSet('restaurantName', restaurantName);
    return ((data['tables'] as List?) ?? [])
        .map((e) => DiningTable.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<DiningTable> createTable(String label) async {
    final data = await _req('POST', '/staff/tables', body: {'label': label});
    return DiningTable.fromJson(data['table'] as Map<String, dynamic>);
  }

  Future<DiningTable> rotateQr(String tableId) async {
    final data = await _req(
      'POST',
      '/staff/tables/$tableId/rotate-qr',
      body: {},
    );
    return DiningTable.fromJson(data['table'] as Map<String, dynamic>);
  }

  String guestUrl(DiningTable t) => '$baseUrl/t/${t.qrToken}';

  Future<List<Order>> kitchenQueue() async {
    final data = await _req('GET', '/staff/kitchen/queue');
    return ((data['orders'] as List?) ?? [])
        .map((e) => Order.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<Order>> activeOrders() async {
    final data = await _req('GET', '/staff/orders/active');
    return ((data['orders'] as List?) ?? [])
        .map((e) => Order.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<Order> setOrderStatus(
    String orderId,
    String status, {
    String? cancelReason,
  }) async {
    final data = await _req(
      'PATCH',
      '/staff/orders/$orderId/status',
      body: {
        'status': status,
        if (cancelReason != null) 'cancelReason': cancelReason,
      },
    );
    liveTick.value++;
    return Order.fromJson(data['order'] as Map<String, dynamic>);
  }

  Future<List<MenuItem>> menu() async {
    final data = await _req('GET', '/staff/menu');
    return ((data['menu'] as List?) ?? [])
        .map((e) => MenuItem.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<MenuItem> createMenuItem(Map<String, dynamic> body) async {
    final data = await _req('POST', '/staff/menu', body: body);
    return MenuItem.fromJson(data['item'] as Map<String, dynamic>);
  }

  Future<MenuItem> updateMenuItem(String id, Map<String, dynamic> body) async {
    final data = await _req('PATCH', '/staff/menu/$id', body: body);
    return MenuItem.fromJson(data['item'] as Map<String, dynamic>);
  }

  Future<MenuItem> setAvailability(String id, bool available) async {
    final data = await _req(
      'PATCH',
      '/staff/menu/$id/availability',
      body: {'isAvailable': available},
    );
    return MenuItem.fromJson(data['item'] as Map<String, dynamic>);
  }

  Future<Bill> createBill(String sessionId) async {
    final data = await _req(
      'POST',
      '/staff/sessions/$sessionId/bill',
      body: {},
    );
    liveTick.value++;
    return Bill.fromJson(data['bill'] as Map<String, dynamic>);
  }

  Future<Bill> payCash(String billId) async {
    final data = await _req('POST', '/staff/bills/$billId/pay-cash', body: {});
    liveTick.value++;
    return Bill.fromJson(data['bill'] as Map<String, dynamic>);
  }

  /// Confirm payment received by method (upi/cash/card). UTR optional.
  Future<Bill> payBill(String billId, String method, {String? utr}) async {
    final data = await _req(
      'POST',
      '/staff/bills/$billId/pay',
      body: {'method': method, if (utr != null && utr.isNotEmpty) 'utr': utr},
    );
    liveTick.value++;
    return Bill.fromJson(data['bill'] as Map<String, dynamic>);
  }

  Future<List<PaymentClaim>> paymentClaims() async {
    final data = await _req('GET', '/staff/payment-claims');
    return ((data['claims'] as List?) ?? [])
        .map((e) => PaymentClaim.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> rejectClaim(String billId, String reason) async {
    await _req(
      'POST',
      '/staff/bills/$billId/payment-claim/reject',
      body: {'reason': reason},
    );
    liveTick.value++;
  }

  /// Full receipt (bill + orders) for re-print/share any time.
  Future<({Bill bill, List<Order> orders, String tableLabel})> receipt(
    String billId,
  ) async {
    final data = await _req('GET', '/staff/bills/$billId/receipt');
    final r = data['receipt'] as Map<String, dynamic>? ?? {};
    return (
      bill: Bill.fromJson(data['bill'] as Map<String, dynamic>),
      orders: ((r['orders'] as List?) ?? [])
          .map((e) => Order.fromJson(e as Map<String, dynamic>))
          .toList(),
      tableLabel: r['tableLabel'] as String? ?? '',
    );
  }

  // --- Anti-mischief ---
  Future<Map<String, dynamic>> openSession(String tableId) async {
    final data = await _req(
      'POST',
      '/staff/tables/$tableId/open-session',
      body: {},
    );
    liveTick.value++;
    return data['session'] as Map<String, dynamic>;
  }

  Future<void> allowDevice(String sessionId) async {
    await _req('POST', '/staff/sessions/$sessionId/allow-device', body: {});
    liveTick.value++;
  }

  Future<String?> regeneratePin(String sessionId) async {
    final data = await _req(
      'POST',
      '/staff/sessions/$sessionId/regenerate-pin',
      body: {},
    );
    liveTick.value++;
    return (data['session'] as Map<String, dynamic>?)?['pin'] as String?;
  }

  Future<void> closeSession(String sessionId) async {
    await _req('POST', '/staff/sessions/$sessionId/close', body: {});
    liveTick.value++;
  }

  Future<void> setPinMode(bool enabled) async {
    final data = await _req(
      'PATCH',
      '/staff/settings/pin-mode',
      body: {'enabled': enabled},
    );
    pinModeEnabled = data['pinModeEnabled'] as bool? ?? enabled;
    liveTick.value++;
  }

  // --- Open/close + subscription (Batch A, admin) ---
  Future<void> setOpenStatus({bool? open, String? note}) async {
    final data = await _req(
      'PATCH',
      '/staff/settings/open-status',
      body: {
        if (open != null) 'isOpen': open,
        if (note != null) 'openingHoursNote': note.isEmpty ? null : note,
      },
    );
    isOpen = data['isOpen'] as bool? ?? isOpen;
    openingHoursNote = data['openingHoursNote'] as String?;
    liveTick.value++;
  }

  Future<Map<String, dynamic>?> fetchSubscription() async {
    if (!(staff?.isAdmin ?? false)) return null;
    final data = await _req('GET', '/staff/settings/subscription');
    subscription = data['subscription'] as Map<String, dynamic>?;
    return subscription;
  }

  Future<DaySummary> daySummary() async {
    final data = await _req('GET', '/staff/reports/day-summary');
    return DaySummary.fromJson(data['summary'] as Map<String, dynamic>);
  }
}
