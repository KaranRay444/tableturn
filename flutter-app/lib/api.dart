import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'platform.dart';

import 'package:socket_io_client/socket_io_client.dart' as io;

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
              .timeout(const Duration(seconds: 45)),
        _ => throw ApiException('Bad method'),
      };
      online.value = true;
    } on TimeoutException {
      online.value = false;
      throw ApiException(
        'Server slow hai — Render free server jag raha hoga, 30 sec me dobara try karo.',
      );
    } catch (e) {
      if (e is ApiException) rethrow;
      online.value = false;
      throw ApiException('Network nahi mil raha. Internet check karo.');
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
      throw ApiException('Session expire ho gaya, dobara login karo.', 401);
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
    ]) {
      _socket!.on(ev, (_) => liveTick.value++);
    }
    _socket!.onConnect((_) => online.value = true);
    _socket!.onDisconnect((_) {});
  }

  Future<List<DiningTable>> tables() async {
    final data = await _req('GET', '/staff/tables');
    restaurantName = (data['restaurantName'] as String?) ?? restaurantName;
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

  Future<Order> setOrderStatus(String orderId, String status) async {
    final data = await _req(
      'PATCH',
      '/staff/orders/$orderId/status',
      body: {'status': status},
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

  Future<DaySummary> daySummary() async {
    final data = await _req('GET', '/staff/reports/day-summary');
    return DaySummary.fromJson(data['summary'] as Map<String, dynamic>);
  }
}
