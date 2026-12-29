import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:shared_preferences/shared_preferences.dart';
import 'package:tableturn/prefs.dart';
import 'package:tableturn/screens/receipt.dart';
import 'package:tableturn/theme.dart';
import 'package:tableturn/i18n.dart';
import 'package:tableturn/models.dart';

void main() {
  v130Tests();
  test('rupees formatting', () {
    expect(rupees(9900), '₹99');
    expect(rupees(9950), '₹99.50');
  });

  test('menu item imageUrl parsing', () {
    final withPhoto = MenuItem.fromJson({
      'id': '1',
      'name': 'Paneer',
      'category': 'Main',
      'pricePaise': 24900,
      'isAvailable': true,
      'isVeg': true,
      'imageUrl': 'https://example.com/paneer.jpg',
    });
    expect(withPhoto.imageUrl, 'https://example.com/paneer.jpg');
    final noPhoto = MenuItem.fromJson({
      'id': '2',
      'name': 'Dal',
      'category': 'Main',
      'pricePaise': 14900,
      'isAvailable': true,
      'isVeg': true,
      'imageUrl': '  ',
    });
    expect(noPhoto.imageUrl, isNull);
  });

  test('i18n dictionary complete in all 3 languages, default English', () {
    expect(L.lang.value, AppLang.en);
    for (final key in L.allKeys) {
      expect(L.complete(key), isTrue, reason: 'missing translation: $key');
    }
    expect(L.t('home'), 'Home');
    L.lang.value = AppLang.hi;
    expect(L.t('tables'), 'टेबल');
    L.lang.value = AppLang.hinglish;
    expect(L.t('cancelDone'), contains('cancel'));
    L.lang.value = AppLang.en;
  });

  test('payment claim parsing', () {
    final c = PaymentClaim.fromJson({
      'billId': 'b1',
      'sessionId': 's1',
      'tableLabel': 'T3',
      'method': 'upi',
      'amountPaise': 52500,
      'utr': '123456789012',
      'claimedAt': '2026-12-29T10:00:00Z',
    });
    expect(c.amountPaise, 52500);
    expect(c.tableLabel, 'T3');
  });

  test('receipt items aggregate and skip cancelled', () {
    Order order(String status, int qty) => Order(
          id: 'o$status$qty',
          sessionId: 's',
          tableId: 't',
          status: status,
          createdAt: DateTime.utc(2026, 12, 29),
          items: [OrderItem(name: 'Naan', pricePaise: 4900, quantity: qty)],
        );
    final items = aggregateReceiptItems([
      order('served', 2),
      order('served', 1),
      order('cancelled', 5),
    ]);
    expect(items.length, 1);
    expect(items.single.quantity, 3);
    expect(
      istDateTime(DateTime.utc(2026, 12, 29, 10, 0)),
      contains('3:30 PM IST'),
    );
  });
}

// --- v1.3.0 additions -------------------------------------------------------

void v130Tests() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('sales report parsing + CSV', () {
    final r = SalesReport.fromJson({
      'from': '2026-12-23',
      'to': '2026-12-29',
      'totals': {
        'revenuePaise': 150000,
        'billsPaid': 12,
        'ordersPlaced': 15,
        'cashPaise': 50000,
        'upiPaise': 90000,
        'cardPaise': 10000,
        'onlinePaise': 100000,
        'gstPaise': 7143,
      },
      'daily': [
        {
          'date': '2026-12-29',
          'revenuePaise': 150000,
          'billsPaid': 12,
          'ordersPlaced': 15,
        },
      ],
      'topItems': [
        {'name': 'Paneer, Butter', 'quantity': 9, 'revenuePaise': 224100},
      ],
      'cancelledOrders': [
        {'id': 'x'},
      ],
    });
    expect(r.revenuePaise, 150000);
    expect(r.daily.single.billsPaid, 12);
    expect(r.cancelledCount, 1);
    final csv = salesCsv(r, 'Test Dhaba');
    expect(csv, contains('2026-12-29,1500.00,12,15'));
    expect(csv, contains('"Paneer, Butter",9,2241.00'));
    expect(csv, contains('UPI (Rs),900.00'));
  });

  test('IST date helpers', () {
    final now = DateTime.utc(2026, 12, 29, 20, 0); // 01:30 IST next day
    expect(istDateDaysAgo(0, nowUtc: now), '2026-12-30');
    expect(istDateDaysAgo(6, nowUtc: now), '2026-12-24');
    expect(istMonthStart(nowUtc: now), '2026-12-01');
  });

  test('checklist from live counts', () {
    final items = buildChecklist(
      tableCount: 5,
      menuCount: 0,
      upiReady: false,
      brandingSet: true,
      staffCount: 1,
      isOpen: true,
    );
    expect(items.where((i) => i.done).length, 3);
    expect(items.firstWhere((i) => i.key == 'chkUpi').done, isFalse);
  });

  test('branding + payment parsing', () {
    final b = Branding.fromJson({
      'logoUrl': ' ',
      'receiptFooter': 'Dhanyavaad!',
      'gstin': '24ABCDE1234F1Z5',
    });
    expect(b.logoUrl, isNull);
    expect(b.isSet, isTrue);
    final pay = PaymentSettings.fromJson({
      'upiId': 'dhaba@okhdfcbank',
      'acceptUpi': true,
      'acceptCash': true,
      'acceptCard': false,
    });
    expect(pay.upiReady, isTrue);
    expect(pay.acceptCard, isFalse);
  });

  test('prefs persist theme/accent/sound', () async {
    SharedPreferences.setMockInitialValues({});
    await AppPrefs.instance.load();
    expect(AppPrefs.instance.dark, isFalse);
    expect(AppPrefs.instance.accent, AccentChoice.black);
    await AppPrefs.instance.setDark(true);
    await AppPrefs.instance.setAccent(AccentChoice.orange);
    await AppPrefs.instance.setSound(false);
    final sp = await SharedPreferences.getInstance();
    expect(sp.getBool('pref_dark'), isTrue);
    expect(sp.getString('pref_accent'), 'orange');
    expect(sp.getBool('pref_sound'), isFalse);
    // Dark + orange accent palette flips.
    expect(kCream, const Color(0xFF171410));
    expect(kAccent, const Color(0xFFF97316));
    expect(appTheme().brightness, Brightness.dark);
    await AppPrefs.instance.setDark(false);
    await AppPrefs.instance.setAccent(AccentChoice.black);
    await AppPrefs.instance.setSound(true);
    expect(kCream, const Color(0xFFFAF5EC));
    expect(appTheme().brightness, Brightness.light);
  });

  testWidgets('receipt reel: printer slot, PAID, tear button', (tester) async {
    SharedPreferences.setMockInitialValues({});
    await AppPrefs.instance.load();
    final bill = Bill(
      id: 'bill123456',
      sessionId: 's1',
      status: 'paid',
      subtotalPaise: 50000,
      cgstPaise: 1250,
      sgstPaise: 1250,
      totalPaise: 52500,
      paymentMethod: 'upi',
      paidAt: DateTime.utc(2026, 12, 29, 10),
    );
    await tester.pumpWidget(
      MaterialApp(
        theme: appTheme(),
        home: ReceiptScreen(
          bill: bill,
          tableLabel: 'T3',
          orders: [
            Order(
              id: 'o1',
              sessionId: 's1',
              tableId: 't3',
              status: 'served',
              createdAt: DateTime.utc(2026, 12, 29, 9),
              items: [
                OrderItem(name: 'Paneer Tikka', pricePaise: 25000, quantity: 2),
              ],
            ),
          ],
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 100));
    await tester.pump(const Duration(seconds: 2));
    expect(find.textContaining('PAID'), findsWidgets);
    expect(find.text('Paneer Tikka'), findsNothing); // shown as 2X Paneer Tikka
    expect(find.textContaining('Paneer Tikka'), findsOneWidget);
    expect(find.text('Tear receipt'), findsOneWidget);
    expect(find.text('Re-print receipt'), findsOneWidget);
  });

  test('bundled sound assets decode as wav', () async {
    for (final name in ['printer', 'tear', 'ding']) {
      final b64 = await rootBundle.loadString('assets/sounds/$name.wav.b64');
      final bytes = base64Decode(b64.replaceAll(RegExp(r'\s'), ''));
      expect(String.fromCharCodes(bytes.sublist(0, 4)), 'RIFF');
      expect(String.fromCharCodes(bytes.sublist(8, 12)), 'WAVE');
      expect(bytes.length, greaterThan(10000));
    }
  });
}
