import 'package:flutter_test/flutter_test.dart';
import 'package:tableturn/models.dart';

void main() {
  test('rupees formatting', () {
    expect(rupees(9900), '₹99');
    expect(rupees(9950), '₹99.50');
  });
}
