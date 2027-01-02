import 'i18n.dart';

class Staff {
  final String id, email, role, restaurantId;
  Staff({
    required this.id,
    required this.email,
    required this.role,
    required this.restaurantId,
  });
  factory Staff.fromJson(Map<String, dynamic> j) => Staff(
        id: j['id'] as String,
        email: j['email'] as String,
        role: j['role'] as String,
        restaurantId: j['restaurantId'] as String,
      );
  bool get isAdmin => role == 'admin';
  bool get canBill => role == 'admin' || role == 'cashier';
  bool get canKitchen => role == 'admin' || role == 'kitchen';
}

class OrderItem {
  final String name;
  final int pricePaise, quantity;
  final String? note;
  OrderItem({
    required this.name,
    required this.pricePaise,
    required this.quantity,
    this.note,
  });
  factory OrderItem.fromJson(Map<String, dynamic> j) => OrderItem(
        name: j['name'] as String,
        pricePaise: (j['pricePaise'] as num).toInt(),
        quantity: (j['quantity'] as num).toInt(),
        note: j['note'] as String?,
      );
  int get totalPaise => pricePaise * quantity;
}

class Order {
  final String id, sessionId, tableId, status;
  final String? cancelReason;
  final List<OrderItem> items;
  final DateTime createdAt;
  Order({
    required this.id,
    required this.sessionId,
    required this.tableId,
    required this.status,
    this.cancelReason,
    required this.items,
    required this.createdAt,
  });
  factory Order.fromJson(Map<String, dynamic> j) => Order(
        id: j['id'] as String,
        sessionId: j['sessionId'] as String,
        tableId: j['tableId'] as String,
        status: j['status'] as String,
        cancelReason: j['cancelReason'] as String?,
        items: ((j['items'] as List?) ?? [])
            .map((e) => OrderItem.fromJson(e as Map<String, dynamic>))
            .toList(),
        createdAt: DateTime.tryParse(j['createdAt'] as String? ?? '') ??
            DateTime.now(),
      );
  int get totalPaise => items.fold(0, (s, i) => s + i.totalPaise);
  String get shortId =>
      id.length > 6 ? id.substring(0, 6).toUpperCase() : id.toUpperCase();
}

class Bill {
  final String id, sessionId, status;
  final int subtotalPaise, cgstPaise, sgstPaise, totalPaise;
  final String? paymentMethod;
  final String? paymentClaimStatus, claimedMethod, paymentUtr;
  final DateTime? claimedAt;
  final DateTime? createdAt, paidAt;
  Bill({
    required this.id,
    required this.sessionId,
    required this.status,
    required this.subtotalPaise,
    required this.cgstPaise,
    required this.sgstPaise,
    required this.totalPaise,
    this.paymentMethod,
    this.paymentClaimStatus,
    this.claimedMethod,
    this.paymentUtr,
    this.claimedAt,
    this.createdAt,
    this.paidAt,
  });
  factory Bill.fromJson(Map<String, dynamic> j) => Bill(
        id: j['id'] as String,
        sessionId: j['sessionId'] as String,
        status: j['status'] as String,
        subtotalPaise: (j['subtotalPaise'] as num).toInt(),
        cgstPaise: (j['cgstPaise'] as num).toInt(),
        sgstPaise: (j['sgstPaise'] as num).toInt(),
        totalPaise: (j['totalPaise'] as num).toInt(),
        paymentMethod: j['paymentMethod'] as String?,
        paymentClaimStatus: j['paymentClaimStatus'] as String?,
        claimedMethod: j['claimedMethod'] as String?,
        paymentUtr: j['paymentUtr'] as String?,
        claimedAt: DateTime.tryParse(j['claimedAt'] as String? ?? ''),
        createdAt: DateTime.tryParse(j['createdAt'] as String? ?? ''),
        paidAt: DateTime.tryParse(j['paidAt'] as String? ?? ''),
      );
  bool get isPaid => status == 'paid';
  String get shortId =>
      id.length > 8 ? id.substring(0, 8).toUpperCase() : id.toUpperCase();
}

/// Merge same name+price lines across orders for a receipt (cancelled skipped).
List<OrderItem> aggregateReceiptItems(List<Order> orders) {
  final byKey = <String, OrderItem>{};
  for (final o in orders.where((o) => o.status != 'cancelled')) {
    for (final i in o.items) {
      final key = '${i.name}|${i.pricePaise}';
      final prev = byKey[key];
      byKey[key] = OrderItem(
        name: i.name,
        pricePaise: i.pricePaise,
        quantity: (prev?.quantity ?? 0) + i.quantity,
      );
    }
  }
  return byKey.values.toList();
}

/// Format a UTC instant as IST (UTC+5:30) without a timezone package.
String istDateTime(DateTime? t) {
  if (t == null) return '';
  final ist = t.toUtc().add(const Duration(hours: 5, minutes: 30));
  String two(int n) => n.toString().padLeft(2, '0');
  final h12 = ist.hour % 12 == 0 ? 12 : ist.hour % 12;
  final ampm = ist.hour < 12 ? 'AM' : 'PM';
  return '${two(ist.day)}/${two(ist.month)}/${ist.year}  $h12:${two(ist.minute)} $ampm IST';
}

class DiningTable {
  final String id, label, qrToken;
  final int? capacity;
  final String? section;
  final Map<String, dynamic>? session;
  final List<Order> orders;
  final Bill? bill;
  final int runningTotalPaise;
  DiningTable({
    required this.id,
    required this.label,
    required this.qrToken,
    this.capacity,
    this.section,
    this.session,
    this.orders = const [],
    this.bill,
    this.runningTotalPaise = 0,
  });
  factory DiningTable.fromJson(Map<String, dynamic> j) => DiningTable(
        id: j['id'] as String,
        label: j['label'] as String,
        qrToken: j['qrToken'] as String,
        capacity: (j['capacity'] as num?)?.toInt(),
        section: j['section'] as String?,
        session: j['session'] as Map<String, dynamic>?,
        orders: ((j['orders'] as List?) ?? [])
            .map((e) => Order.fromJson(e as Map<String, dynamic>))
            .toList(),
        bill: j['bill'] == null
            ? null
            : Bill.fromJson(j['bill'] as Map<String, dynamic>),
        runningTotalPaise: ((j['runningTotalPaise'] as num?) ?? 0).toInt(),
      );
  bool get occupied => session != null;
  String? get sessionId => session?['id'] as String?;
  List<Order> get liveOrders => orders
      .where((o) => o.status != 'cancelled' && o.status != 'paid')
      .toList();
}

class MenuItem {
  final String id, name, category;
  final String? description;
  final int pricePaise;
  final bool isAvailable, isVeg;
  final int? spiceLevel, prepMinutes;
  final String? imageUrl;
  MenuItem({
    required this.id,
    required this.name,
    required this.category,
    this.description,
    required this.pricePaise,
    required this.isAvailable,
    required this.isVeg,
    this.spiceLevel,
    this.prepMinutes,
    this.imageUrl,
  });
  factory MenuItem.fromJson(Map<String, dynamic> j) => MenuItem(
        id: j['id'] as String,
        name: j['name'] as String,
        category: (j['category'] as String?) ?? 'Main',
        description: j['description'] as String?,
        pricePaise: (j['pricePaise'] as num).toInt(),
        isAvailable: j['isAvailable'] as bool? ?? true,
        isVeg: j['isVeg'] as bool? ?? true,
        spiceLevel: (j['spiceLevel'] as num?)?.toInt(),
        prepMinutes: (j['prepMinutes'] as num?)?.toInt(),
        imageUrl: (j['imageUrl'] as String?)?.trim().isEmpty ?? true
            ? null
            : j['imageUrl'] as String,
      );
}

class DaySummary {
  final String date;
  final int ordersPlaced,
      billsPaid,
      revenuePaise,
      cashPaise,
      onlinePaise,
      avgBillPaise,
      cgstPaise,
      sgstPaise;
  final List<Map<String, dynamic>> topItems;
  final List<Map<String, dynamic>> hourly;
  DaySummary({
    required this.date,
    required this.ordersPlaced,
    required this.billsPaid,
    required this.revenuePaise,
    required this.cashPaise,
    required this.onlinePaise,
    required this.avgBillPaise,
    required this.cgstPaise,
    required this.sgstPaise,
    required this.topItems,
    required this.hourly,
  });
  factory DaySummary.fromJson(Map<String, dynamic> j) => DaySummary(
        date: j['date'] as String? ?? '',
        ordersPlaced: ((j['ordersPlaced'] as num?) ?? 0).toInt(),
        billsPaid: ((j['billsPaid'] as num?) ?? 0).toInt(),
        revenuePaise: ((j['revenuePaise'] as num?) ?? 0).toInt(),
        cashPaise: ((j['cashPaise'] as num?) ?? 0).toInt(),
        onlinePaise: ((j['onlinePaise'] as num?) ?? 0).toInt(),
        avgBillPaise: ((j['avgBillPaise'] as num?) ?? 0).toInt(),
        cgstPaise: ((j['cgstPaise'] as num?) ?? 0).toInt(),
        sgstPaise: ((j['sgstPaise'] as num?) ?? 0).toInt(),
        topItems: ((j['topItems'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
        hourly: ((j['hourly'] as List?) ?? [])
            .map((e) => Map<String, dynamic>.from(e as Map))
            .toList(),
      );
}

String rupees(int paise) {
  final r = paise / 100;
  if (r == r.roundToDouble()) return '₹${r.toStringAsFixed(0)}';
  return '₹${r.toStringAsFixed(2)}';
}

String timeAgo(DateTime t) {
  final d = DateTime.now().difference(t);
  if (d.inMinutes < 1) return L.t('justNow');
  if (d.inMinutes < 60) return L.f('minAgo', {'n': d.inMinutes});
  if (d.inHours < 24) {
    return L.f('hourAgo', {'h': d.inHours, 'm': d.inMinutes % 60});
  }
  return L.f('dayAgo', {'n': d.inDays});
}

/// Pending guest payment claim (staff verify list).
class PaymentClaim {
  final String billId, sessionId, tableLabel, method;
  final int amountPaise;
  final String? utr;
  final DateTime? claimedAt;
  PaymentClaim({
    required this.billId,
    required this.sessionId,
    required this.tableLabel,
    required this.method,
    required this.amountPaise,
    this.utr,
    this.claimedAt,
  });
  factory PaymentClaim.fromJson(Map<String, dynamic> j) => PaymentClaim(
        billId: j['billId'] as String,
        sessionId: j['sessionId'] as String? ?? '',
        tableLabel: j['tableLabel'] as String? ?? '',
        method: j['method'] as String? ?? 'upi',
        amountPaise: ((j['amountPaise'] as num?) ?? 0).toInt(),
        utr: j['utr'] as String?,
        claimedAt: DateTime.tryParse(j['claimedAt'] as String? ?? ''),
      );
}

// --- v1.3.0: malik dashboard / reports / branding ---------------------------

/// GET /staff/reports/sales?from&to (max 62 days, cashier+admin).
class SalesReport {
  final String from, to;
  final int revenuePaise,
      billsPaid,
      ordersPlaced,
      cashPaise,
      upiPaise,
      cardPaise,
      onlinePaise,
      gstPaise;
  final List<({String date, int revenuePaise, int billsPaid, int ordersPlaced})>
      daily;
  final List<Map<String, dynamic>> topItems;
  final int cancelledCount;
  SalesReport({
    required this.from,
    required this.to,
    required this.revenuePaise,
    required this.billsPaid,
    required this.ordersPlaced,
    required this.cashPaise,
    required this.upiPaise,
    required this.cardPaise,
    required this.onlinePaise,
    required this.gstPaise,
    required this.daily,
    required this.topItems,
    required this.cancelledCount,
  });
  factory SalesReport.fromJson(Map<String, dynamic> j) {
    final t = (j['totals'] as Map?) ?? {};
    int n(String k) => ((t[k] as num?) ?? 0).toInt();
    return SalesReport(
      from: j['from'] as String? ?? '',
      to: j['to'] as String? ?? '',
      revenuePaise: n('revenuePaise'),
      billsPaid: n('billsPaid'),
      ordersPlaced: n('ordersPlaced'),
      cashPaise: n('cashPaise'),
      upiPaise: n('upiPaise'),
      cardPaise: n('cardPaise'),
      onlinePaise: n('onlinePaise'),
      gstPaise: n('gstPaise'),
      daily: ((j['daily'] as List?) ?? []).map((e) {
        final d = Map<String, dynamic>.from(e as Map);
        return (
          date: d['date'] as String? ?? '',
          revenuePaise: ((d['revenuePaise'] as num?) ?? 0).toInt(),
          billsPaid: ((d['billsPaid'] as num?) ?? 0).toInt(),
          ordersPlaced: ((d['ordersPlaced'] as num?) ?? 0).toInt(),
        );
      }).toList(),
      topItems: ((j['topItems'] as List?) ?? [])
          .map((e) => Map<String, dynamic>.from(e as Map))
          .toList(),
      cancelledCount: ((j['cancelledOrders'] as List?) ?? []).length,
    );
  }
}

/// Receipt branding (admin GET/PATCH /staff/settings/branding).
class Branding {
  final String? logoUrl, receiptFooter, gstin;
  const Branding({this.logoUrl, this.receiptFooter, this.gstin});
  factory Branding.fromJson(Map<String, dynamic> j) => Branding(
        logoUrl: (j['logoUrl'] as String?)?.trim().isEmpty ?? true
            ? null
            : j['logoUrl'] as String,
        receiptFooter: (j['receiptFooter'] as String?)?.trim().isEmpty ?? true
            ? null
            : j['receiptFooter'] as String,
        gstin: (j['gstin'] as String?)?.trim().isEmpty ?? true
            ? null
            : j['gstin'] as String,
      );
  Map<String, dynamic> toJson() => {
        'logoUrl': logoUrl,
        'receiptFooter': receiptFooter,
        'gstin': gstin,
      };
  bool get isSet => logoUrl != null || receiptFooter != null || gstin != null;
}

/// Admin payment settings (GET/PATCH /staff/settings/payment).
class PaymentSettings {
  final String? upiId;
  final bool acceptUpi, acceptCash, acceptCard;
  const PaymentSettings({
    this.upiId,
    this.acceptUpi = false,
    this.acceptCash = true,
    this.acceptCard = true,
  });
  factory PaymentSettings.fromJson(Map<String, dynamic> j) => PaymentSettings(
        upiId: (j['upiId'] as String?)?.trim().isEmpty ?? true
            ? null
            : j['upiId'] as String,
        acceptUpi: j['acceptUpi'] == true,
        acceptCash: j['acceptCash'] != false,
        acceptCard: j['acceptCard'] != false,
      );
  bool get upiReady => acceptUpi && upiId != null;
}

/// One setup-checklist row, computed from live server data only.
class ChecklistItem {
  final String key; // i18n key
  final bool done;
  final int? goTab; // bottom-nav tab to open, if any
  const ChecklistItem(this.key, this.done, {this.goTab});
}

List<ChecklistItem> buildChecklist({
  required int tableCount,
  required int menuCount,
  required bool upiReady,
  required bool brandingSet,
  required int staffCount,
  required bool isOpen,
}) =>
    [
      ChecklistItem('chkTables', tableCount > 0, goTab: 2),
      ChecklistItem('chkMenu', menuCount > 0, goTab: 4),
      ChecklistItem('chkUpi', upiReady, goTab: 5),
      ChecklistItem('chkBranding', brandingSet, goTab: 5),
      ChecklistItem('chkStaff', staffCount > 1, goTab: 5),
      ChecklistItem('chkOpen', isOpen, goTab: 5),
    ];

/// CSV for a sales report (Excel-friendly: BOM added by caller if wanted).
String salesCsv(SalesReport r, String restaurantName) {
  String esc(Object? v) {
    final s = '${v ?? ''}';
    return s.contains(RegExp('[",\n]')) ? '"${s.replaceAll('"', '""')}"' : s;
  }

  String rs(int paise) => (paise / 100).toStringAsFixed(2);
  final lines = <String>[
    'TableTurn sales report,${esc(restaurantName)}',
    'From,${r.from},To,${r.to}',
    '',
    'Date,Revenue (Rs),Bills paid,Orders placed',
    for (final d in r.daily)
      '${d.date},${rs(d.revenuePaise)},${d.billsPaid},${d.ordersPlaced}',
    '',
    'Totals',
    'Revenue (Rs),${rs(r.revenuePaise)}',
    'Bills paid,${r.billsPaid}',
    'Orders placed,${r.ordersPlaced}',
    'Cash (Rs),${rs(r.cashPaise)}',
    'UPI (Rs),${rs(r.upiPaise)}',
    'Card (Rs),${rs(r.cardPaise)}',
    'Online (Rs),${rs(r.onlinePaise)}',
    'GST (Rs),${rs(r.gstPaise)}',
    'Cancelled orders,${r.cancelledCount}',
    '',
    'Top items,Quantity,Revenue (Rs)',
    for (final i in r.topItems)
      '${esc(i['name'])},${i['quantity'] ?? 0},${rs(((i['revenuePaise'] as num?) ?? 0).toInt())}',
  ];
  return lines.join('\n');
}

/// IST date string YYYY-MM-DD for [daysAgo] days before today (IST).
String istDateDaysAgo(int daysAgo, {DateTime? nowUtc}) {
  final ist = (nowUtc ?? DateTime.now().toUtc())
      .add(const Duration(hours: 5, minutes: 30))
      .subtract(Duration(days: daysAgo));
  String two(int n) => n.toString().padLeft(2, '0');
  return '${ist.year}-${two(ist.month)}-${two(ist.day)}';
}

/// First day of the current IST month, YYYY-MM-DD.
String istMonthStart({DateTime? nowUtc}) {
  final ist = (nowUtc ?? DateTime.now().toUtc()).add(
    const Duration(hours: 5, minutes: 30),
  );
  return '${ist.year}-${ist.month.toString().padLeft(2, '0')}-01';
}
