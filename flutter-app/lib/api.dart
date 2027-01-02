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
  final String? code;
  ApiException(this.message, [this.status, this.code]);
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
        'GET' => await http
            .get(uri, headers: headers)
            .timeout(const Duration(seconds: 45)),
        'POST' => await http
            .post(uri, headers: headers, body: payload)
            .timeout(const Duration(seconds: 45)),
        'PATCH' => await http
            .patch(uri, headers: headers, body: payload)
            .timeout(const Duration(seconds: 45)),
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
    String? code;
    if (data is Map && data['error'] is Map) {
      msg = (data['error']['message'] as String?) ?? msg;
      code = data['error']['code'] as String?;
    }
    if (res.statusCode == 401 && auth) {
      await logout(notify: false);
      throw ApiException(L.t('errSession'), 401);
    }
    throw ApiException(msg, res.statusCode, code);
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

  Future<DiningTable> createTable(
    String label, {
    int? capacity,
    String? section,
  }) async {
    final data = await _req('POST', '/staff/tables', body: {
      'label': label,
      if (capacity != null) 'capacity': capacity,
      if (section != null && section.isNotEmpty) 'section': section,
    });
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

  Future<void> rejectDevice(String sessionId) async {
    await _req('POST', '/staff/sessions/$sessionId/reject-device', body: {});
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

  // --- v1.3.0 malik dashboard / reports / settings -------------------------
  Future<SalesReport> salesReport(String from, String to) async {
    final data = await _req('GET', '/staff/reports/sales?from=$from&to=$to');
    return SalesReport.fromJson(data as Map<String, dynamic>);
  }

  /// Branding for receipts. Preferred source: GET /settings/printing
  /// (any staff role, includes logo/footer/GSTIN). Falls back to the
  /// admin-only branding endpoint, then to the last cached copy, so a
  /// cashier device still prints branded receipts on an older server.
  Branding branding = const Branding();
  Map<String, dynamic>? printing;

  Future<Branding> fetchBranding() async {
    try {
      final data = await _req('GET', '/staff/settings/printing');
      printing = Map<String, dynamic>.from(data['printing'] as Map);
      branding = Branding.fromJson(printing!);
      await Platform.storageSet('branding', jsonEncode(branding.toJson()));
      return branding;
    } catch (_) {
      // Older server without printing settings: try admin branding.
      if (staff?.isAdmin ?? false) {
        try {
          final data = await _req('GET', '/staff/settings/branding');
          branding = Branding.fromJson(
            Map<String, dynamic>.from(data['branding'] as Map),
          );
          await Platform.storageSet('branding', jsonEncode(branding.toJson()));
          return branding;
        } catch (_) {}
      }
      final cached = await Platform.storageGet('branding');
      if (cached != null) {
        try {
          branding = Branding.fromJson(
            jsonDecode(cached) as Map<String, dynamic>,
          );
        } catch (_) {}
      }
      return branding;
    }
  }

  Future<Branding> saveBranding({
    String? logoUrl,
    String? receiptFooter,
    String? gstin,
    bool clearLogo = false,
  }) async {
    final data = await _req(
      'PATCH',
      '/staff/settings/branding',
      body: {
        if (clearLogo) 'logoUrl': '',
        if (logoUrl != null) 'logoUrl': logoUrl,
        if (receiptFooter != null) 'receiptFooter': receiptFooter,
        if (gstin != null) 'gstin': gstin,
      },
    );
    branding = Branding.fromJson(
      Map<String, dynamic>.from(data['branding'] as Map),
    );
    await Platform.storageSet('branding', jsonEncode(branding.toJson()));
    liveTick.value++;
    return branding;
  }

  Future<Map<String, dynamic>?> fetchPrinting() async {
    try {
      final data = await _req('GET', '/staff/settings/printing');
      printing = Map<String, dynamic>.from(data['printing'] as Map);
      branding = Branding.fromJson(printing!);
      return printing;
    } catch (_) {
      return null; // older server
    }
  }

  Future<Map<String, dynamic>> savePrinting(Map<String, dynamic> patch) async {
    final data = await _req('PATCH', '/staff/settings/printing', body: patch);
    printing = Map<String, dynamic>.from(data['printing'] as Map);
    branding = Branding.fromJson(printing!);
    liveTick.value++;
    return printing!;
  }

  Future<PaymentSettings> fetchPaymentSettings() async {
    final data = await _req('GET', '/staff/settings/payment');
    return PaymentSettings.fromJson(
      Map<String, dynamic>.from(data['payment'] as Map),
    );
  }

  Future<PaymentSettings> savePaymentSettings({
    String? upiId,
    bool? acceptUpi,
    bool? acceptCash,
    bool? acceptCard,
  }) async {
    final data = await _req(
      'PATCH',
      '/staff/settings/payment',
      body: {
        if (upiId != null) 'upiId': upiId,
        if (acceptUpi != null) 'acceptUpi': acceptUpi,
        if (acceptCash != null) 'acceptCash': acceptCash,
        if (acceptCard != null) 'acceptCard': acceptCard,
      },
    );
    liveTick.value++;
    return PaymentSettings.fromJson(
      Map<String, dynamic>.from(data['payment'] as Map),
    );
  }

  Future<({String name, int gstRateBps})> fetchRestaurantSettings() async {
    final data = await _req('GET', '/staff/settings/restaurant');
    final r = Map<String, dynamic>.from(data['restaurant'] as Map);
    return (
      name: r['name'] as String? ?? restaurantName,
      gstRateBps: ((r['gstRateBps'] as num?) ?? 0).toInt(),
    );
  }

  Future<void> saveRestaurantSettings({String? name, int? gstRateBps}) async {
    final data = await _req(
      'PATCH',
      '/staff/settings/restaurant',
      body: {
        if (name != null) 'name': name,
        if (gstRateBps != null) 'gstRateBps': gstRateBps,
      },
    );
    final r = Map<String, dynamic>.from(data['restaurant'] as Map);
    restaurantName = r['name'] as String? ?? restaurantName;
    await Platform.storageSet('restaurantName', restaurantName);
    liveTick.value++;
  }

  /// Staff count for the setup checklist (admin only; 0 if unavailable).
  Future<int> memberCount() async {
    if (!(staff?.isAdmin ?? false)) return 0;
    try {
      final data = await _req('GET', '/staff/members');
      return ((data['members'] as List?) ?? []).length;
    } catch (_) {
      return 0;
    }
  }

  // --- Print register (reprint reason + limit, 29 Dec 2026) ----------------
  /// Current print count for a bill; null when the server has no print
  /// register yet (older deploy) — UI then hides the count.
  Future<({int printCount, int maxPrints})?> billPrints(String billId) async {
    try {
      final data = await _req('GET', '/staff/bills/$billId/prints');
      return (
        printCount: ((data['printCount'] as num?) ?? 0).toInt(),
        maxPrints: ((data['maxPrints'] as num?) ?? 3).toInt(),
      );
    } catch (_) {
      return null;
    }
  }

  /// Register one bill print/share. Throws ApiException with the server's
  /// message on REPRINT_REASON_REQUIRED / PRINT_LIMIT so the UI can ask
  /// for a reason or an admin override. Returns null on older servers.
  Future<({int printCount, int maxPrints, bool isReprint})?> registerBillPrint(
    String billId, {
    String? reason,
    bool override = false,
  }) async {
    try {
      final data = await _req(
        'POST',
        '/staff/bills/$billId/print',
        body: {
          if (reason != null && reason.isNotEmpty) 'reason': reason,
          if (override) 'override': true,
        },
      );
      return (
        printCount: ((data['printCount'] as num?) ?? 0).toInt(),
        maxPrints: ((data['maxPrints'] as num?) ?? 3).toInt(),
        isReprint: data['isReprint'] == true,
      );
    } on ApiException catch (e) {
      if (e.status == 404) return null; // older server, no print register
      rethrow;
    }
  }
}
