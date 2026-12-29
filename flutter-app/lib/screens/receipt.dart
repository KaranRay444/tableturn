import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../api.dart';
import '../models.dart';
import '../platform.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Thermal-receipt style bill view. Share sends a PNG of the receipt via the
/// existing platform share sheet (WhatsApp / printer apps). Direct 58/80mm
/// thermal printing needs a Bluetooth/USB printer package decision — not
/// bundled yet, so no fake "Print" button.
class ReceiptScreen extends StatefulWidget {
  final Bill bill;
  final String tableLabel;
  final List<Order> orders;
  const ReceiptScreen({
    super.key,
    required this.bill,
    required this.tableLabel,
    required this.orders,
  });
  @override
  State<ReceiptScreen> createState() => _ReceiptScreenState();
}

class _ReceiptScreenState extends State<ReceiptScreen> {
  final _boundaryKey = GlobalKey();
  bool _sharing = false;

  Future<void> _share() async {
    setState(() => _sharing = true);
    try {
      final boundary = _boundaryKey.currentContext!.findRenderObject()
          as RenderRepaintBoundary;
      final image = await boundary.toImage(pixelRatio: 3);
      final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
      if (byteData == null) throw Exception('Receipt image nahi bani');
      await Platform.sharePng(
        byteData.buffer.asUint8List(),
        'tableturn-bill-${widget.bill.shortId}.png',
        '${Api.instance.restaurantName} — Table ${widget.tableLabel} bill '
            '${rupees(widget.bill.totalPaise)}'
            '${widget.bill.isPaid ? ' (PAID)' : ''}',
      );
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bill = widget.bill;
    final items = aggregateReceiptItems(widget.orders);
    final when = bill.paidAt ?? bill.createdAt;
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 12, 18, 4),
              child: Row(
                children: [
                  CircleIconButton(
                    icon: Icons.arrow_back_rounded,
                    onTap: () => Navigator.pop(context),
                  ),
                  const SizedBox(width: 14),
                  Expanded(
                    child: TwoToneHeadline(
                      black: bill.isPaid ? 'Payment successful, ' : 'Bill, ',
                      grey: 'receipt',
                      size: 23,
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(28, 16, 28, 16),
                child: RepaintBoundary(
                  key: _boundaryKey,
                  child: Container(
                    color: Colors.white,
                    padding: const EdgeInsets.fromLTRB(22, 24, 22, 20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          Api.instance.restaurantName,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            fontSize: 20,
                            fontWeight: FontWeight.w900,
                            letterSpacing: -0.3,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          'Table ${widget.tableLabel}  •  BILL #${bill.shortId}'
                          '${bill.isPaid ? '  •  PAID' : ''}',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: bill.isPaid
                                ? const Color(0xFF16A34A)
                                : kGreyText,
                            fontSize: 12.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                        if (when != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 3),
                            child: Text(
                              istDateTime(when),
                              textAlign: TextAlign.center,
                              style: const TextStyle(
                                color: kGreyText,
                                fontSize: 12,
                              ),
                            ),
                          ),
                        const SizedBox(height: 10),
                        Center(
                          child: Text(
                            rupees(bill.totalPaise),
                            style: const TextStyle(
                              fontSize: 34,
                              fontWeight: FontWeight.w900,
                              letterSpacing: -0.6,
                            ),
                          ),
                        ),
                        const _DashedLine(),
                        if (items.isEmpty)
                          const Padding(
                            padding: EdgeInsets.symmetric(vertical: 6),
                            child: Text(
                              'Item details is device par available nahi hain.',
                              textAlign: TextAlign.center,
                              style: TextStyle(color: kGreyText, fontSize: 12),
                            ),
                          )
                        else
                          ...items.map(
                            (i) => Padding(
                              padding: const EdgeInsets.only(bottom: 7),
                              child: Row(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Expanded(
                                    child: Text(
                                      '${i.quantity} × ${i.name}',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w600,
                                        fontSize: 13.5,
                                      ),
                                    ),
                                  ),
                                  Text(
                                    rupees(i.totalPaise),
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w800,
                                      fontSize: 13.5,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ),
                        const _DashedLine(),
                        _row('Subtotal', bill.subtotalPaise),
                        if (bill.cgstPaise > 0) _row('CGST', bill.cgstPaise),
                        if (bill.sgstPaise > 0) _row('SGST', bill.sgstPaise),
                        const _DashedLine(),
                        _row('TOTAL', bill.totalPaise, bold: true),
                        if (bill.isPaid && bill.paymentMethod != null)
                          Padding(
                            padding: const EdgeInsets.only(top: 4),
                            child: Text(
                              'Paid via ${bill.paymentMethod}',
                              style: const TextStyle(
                                color: Color(0xFF16A34A),
                                fontWeight: FontWeight.w800,
                                fontSize: 12.5,
                              ),
                            ),
                          ),
                        const SizedBox(height: 16),
                        const Text(
                          'HAVE A NICE DAY!',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            fontWeight: FontWeight.w900,
                            letterSpacing: 1.2,
                            fontSize: 13,
                          ),
                        ),
                        const SizedBox(height: 10),
                        _Barcode(seed: bill.id),
                        const SizedBox(height: 5),
                        Text(
                          bill.shortId,
                          textAlign: TextAlign.center,
                          style: const TextStyle(
                            color: kGreyText,
                            fontSize: 11,
                            letterSpacing: 2,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 4, 18, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  PressScale(
                    child: FilledButton.icon(
                      onPressed: _sharing ? null : _share,
                      icon: const Icon(Icons.share_rounded),
                      label: Text(
                        _sharing ? 'Share ho raha hai…' : 'Share bill',
                      ),
                    ),
                  ),
                  const SizedBox(height: 8),
                  const Text(
                    'Thermal printer (58/80mm) se direct print ke liye printer '
                    'package/setup chahiye — abhi bill image share karke '
                    'printer app se print kar sakte ho.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: kGreyText, fontSize: 11.5),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _row(String label, int paise, {bool bold = false}) => Padding(
    padding: const EdgeInsets.only(bottom: 6),
    child: Row(
      children: [
        Text(
          label,
          style: TextStyle(
            fontWeight: bold ? FontWeight.w900 : FontWeight.w500,
            fontSize: bold ? 16 : 13.5,
          ),
        ),
        const Spacer(),
        Text(
          rupees(paise),
          style: TextStyle(
            fontWeight: FontWeight.w900,
            fontSize: bold ? 18 : 13.5,
          ),
        ),
      ],
    ),
  );
}

class _DashedLine extends StatelessWidget {
  const _DashedLine();
  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.symmetric(vertical: 12),
    child: LayoutBuilder(
      builder: (_, c) => Row(
        children: List.generate(
          (c.maxWidth / 9).floor(),
          (_) => Container(
            width: 5,
            height: 1.4,
            margin: const EdgeInsets.only(right: 4),
            color: const Color(0xFFD8D2C4),
          ),
        ),
      ),
    ),
  );
}

/// Decorative barcode-style bars derived from the bill id (not scannable).
class _Barcode extends StatelessWidget {
  final String seed;
  const _Barcode({required this.seed});
  @override
  Widget build(BuildContext context) {
    var h = 7;
    final widths = <double>[];
    for (var i = 0; i < 42; i++) {
      h = (h * 31 + seed.codeUnitAt(i % seed.length)) & 0x7fffffff;
      widths.add(1.5 + (h % 4));
    }
    return Center(
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          for (var i = 0; i < widths.length; i++)
            Container(
              width: widths[i],
              height: 38,
              margin: const EdgeInsets.only(right: 2),
              color: i.isEven ? kInk : Colors.transparent,
            ),
        ],
      ),
    );
  }
}
