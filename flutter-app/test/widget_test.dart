import 'package:flutter_test/flutter_test.dart';
import 'package:tableturn/i18n.dart';
import 'package:tableturn/models.dart';

void main() {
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
