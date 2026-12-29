import 'dart:convert';
import 'dart:math' as math;
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../platform.dart';
import '../sounds.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Reel-style receipt (v1.3.0): printer slot on top, paper feeds out
/// tilted with serrated edges, printer/tear/ding sounds, orange Tear
/// button. Re-print registers on the server print register (reason from
/// the 2nd print, owner limit + admin override) and shares the receipt
/// image via the existing share sheet — staff only, no customer print.
/// Paper stays white/black in both themes: it is paper.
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

class _ReceiptScreenState extends State<ReceiptScreen>
    with TickerProviderStateMixin {
  final _boundaryKey = GlobalKey();
  late final AnimationController _feed = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 1500),
  );
  late final AnimationController _tear = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 650),
  );
  bool _sharing = false;
  bool _torn = false;
  int? _printCount;
  int? _maxPrints;

  @override
  void initState() {
    super.initState();
    _start();
  }

  Future<void> _start() async {
    await Api.instance.fetchBranding();
    final prints = await Api.instance.billPrints(widget.bill.id);
    if (mounted && prints != null) {
      setState(() {
        _printCount = prints.printCount;
        _maxPrints = prints.maxPrints;
      });
    }
    if (!mounted) return;
    Sounds.play(AppSound.printer);
    await _feed.forward();
    if (mounted && widget.bill.isPaid) Sounds.play(AppSound.ding);
  }

  @override
  void dispose() {
    _feed.dispose();
    _tear.dispose();
    super.dispose();
  }

  Future<void> _shareImage() async {
    final boundary = _boundaryKey.currentContext!.findRenderObject()
        as RenderRepaintBoundary;
    final image = await boundary.toImage(pixelRatio: 3);
    final byteData = await image.toByteData(format: ui.ImageByteFormat.png);
    if (byteData == null) throw Exception(L.t('receiptImageFailed'));
    await Platform.sharePng(
      byteData.buffer.asUint8List(),
      'tableturn-bill-${widget.bill.shortId}.png',
      '${Api.instance.restaurantName} — Table ${widget.tableLabel} bill '
          '${rupees(widget.bill.totalPaise)}'
          '${widget.bill.isPaid ? ' (PAID)' : ''}',
    );
  }

  /// Re-print: register with the server (reason/limit rules), then share.
  Future<void> _reprint() async {
    if (_sharing) return;
    setState(() => _sharing = true);
    try {
      String? reason;
      if ((_printCount ?? 0) >= 1) {
        reason = await _askReason();
        if (reason == null) return;
      }
      try {
        final res = await Api.instance.registerBillPrint(
          widget.bill.id,
          reason: reason,
        );
        if (res != null && mounted) {
          setState(() {
            _printCount = res.printCount;
            _maxPrints = res.maxPrints;
          });
        }
      } on ApiException catch (e) {
        if (e.code == 'REPRINT_REASON_REQUIRED') {
          reason = await _askReason();
          if (reason == null) return;
          final res = await Api.instance.registerBillPrint(
            widget.bill.id,
            reason: reason,
          );
          if (res != null && mounted) {
            setState(() {
              _printCount = res.printCount;
              _maxPrints = res.maxPrints;
            });
          }
        } else if (e.code == 'PRINT_LIMIT') {
          final overridden = await _askOverride(e.message);
          if (!overridden) return;
        } else {
          rethrow;
        }
      }
      Sounds.play(AppSound.printer);
      await _shareImage();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  Future<bool> _askOverride(String message) async {
    final isAdmin = Api.instance.staff?.isAdmin ?? false;
    if (!isAdmin) {
      if (mounted) showSnack(context, message, error: true);
      return false;
    }
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(L.t('reprint')),
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(L.t('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Override'),
          ),
        ],
      ),
    );
    if (ok != true) return false;
    final reason = await _askReason();
    if (reason == null) return false;
    final res = await Api.instance.registerBillPrint(
      widget.bill.id,
      reason: reason,
      override: true,
    );
    if (res != null && mounted) {
      setState(() {
        _printCount = res.printCount;
        _maxPrints = res.maxPrints;
      });
    }
    return true;
  }

  /// Reason sheet; sends the canonical Hinglish wording the web uses.
  Future<String?> _askReason() {
    const canonical = [
      'Customer ne manga',
      'Printer jam / print kharab',
      'Bill kho gaya',
      'Other',
    ];
    const keys = ['rrCustomer', 'rrPrinter', 'rrLost', 'rrOther'];
    int? picked;
    final other = TextEditingController();
    return showModalBottomSheet<String>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final valid =
              picked != null && (picked != 3 || other.text.trim().length >= 3);
          return Padding(
            padding: EdgeInsets.fromLTRB(
              22,
              14,
              22,
              MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Center(
                  child: Container(
                    width: 44,
                    height: 5,
                    decoration: BoxDecoration(
                      color: kCardBorder,
                      borderRadius: BorderRadius.circular(999),
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Text(
                  L.t('reprintReasonTitle'),
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  L.t('reprintReasonSub'),
                  style: TextStyle(color: kGreyText, fontSize: 13),
                ),
                const SizedBox(height: 14),
                for (var i = 0; i < keys.length; i++)
                  Padding(
                    padding: const EdgeInsets.only(bottom: 9),
                    child: PressScale(
                      onTap: () => setSheet(() => picked = i),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 240),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 14,
                        ),
                        decoration: BoxDecoration(
                          color: picked == i ? kAccent : kSoft,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Row(
                          children: [
                            Icon(
                              picked == i
                                  ? Icons.radio_button_checked_rounded
                                  : Icons.radio_button_unchecked_rounded,
                              size: 19,
                              color: picked == i ? kOnAccent : kGreyText,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                L.t(keys[i]),
                                style: TextStyle(
                                  color: picked == i ? kOnAccent : kInk,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                if (picked == 3)
                  TextField(
                    controller: other,
                    maxLength: 160,
                    onChanged: (_) => setSheet(() {}),
                    decoration: InputDecoration(
                      hintText: L.t('cancelOtherHint'),
                    ),
                  ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () => Navigator.pop(ctx),
                        child: Text(L.t('back')),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      flex: 2,
                      child: FilledButton(
                        onPressed: valid
                            ? () => Navigator.pop(
                                  ctx,
                                  picked == 3
                                      ? other.text.trim()
                                      : canonical[picked!],
                                )
                            : null,
                        child: Text(L.t('reprint')),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          );
        },
      ),
    );
  }

  Future<void> _tearOff() async {
    if (_torn) return;
    _torn = true;
    Sounds.play(AppSound.tear);
    Sounds.buzz(heavy: true);
    await _tear.forward();
    if (mounted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final bill = widget.bill;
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
                      black: bill.isPaid
                          ? L.t('paymentSuccessful')
                          : L.t('billWord'),
                      grey: L.t('receiptWord'),
                      size: 23,
                    ),
                  ),
                  if (_printCount != null)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 11,
                        vertical: 6,
                      ),
                      decoration: BoxDecoration(
                        color: kSoft,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        '${L.f('printCount', {'n': _printCount})}'
                        '${_maxPrints != null ? ' / $_maxPrints' : ''}',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          fontSize: 12,
                        ),
                      ),
                    ),
                ],
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 10, 20, 8),
                child: Column(
                  children: [
                    _printerSlot(),
                    AnimatedBuilder(
                      animation: Listenable.merge([_feed, _tear]),
                      builder: (_, child) {
                        final feed = Curves.easeOutCubic.transform(
                          _feed.value,
                        );
                        final tear = Curves.easeInCubic.transform(_tear.value);
                        return Opacity(
                          opacity: 1 - tear,
                          child: Transform.translate(
                            offset: Offset(26 * tear, 130 * tear),
                            child: Transform.rotate(
                              angle: -0.035 - 0.16 * tear,
                              child: ClipRect(
                                child: Align(
                                  alignment: Alignment.topCenter,
                                  heightFactor: 0.05 + 0.95 * feed,
                                  child: child,
                                ),
                              ),
                            ),
                          ),
                        );
                      },
                      child: RepaintBoundary(
                        key: _boundaryKey,
                        child: _paper(),
                      ),
                    ),
                    const SizedBox(height: 20),
                    Text(
                      bill.isPaid
                          ? L.t('paymentSuccessful').trim()
                          : L.t('receiptReady').trim(),
                      style: const TextStyle(
                        fontSize: 19,
                        fontWeight: FontWeight.w900,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Text(
                      L.t('tearItOff'),
                      style: TextStyle(color: kGreyText, fontSize: 13),
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(18, 6, 18, 18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: OutlinedButton.icon(
                          onPressed: _sharing ? null : _reprint,
                          icon: const Icon(Icons.print_rounded, size: 19),
                          label: Text(
                            _sharing ? L.t('printingWord') : L.t('reprint'),
                          ),
                          style: OutlinedButton.styleFrom(
                            padding: const EdgeInsets.symmetric(vertical: 16),
                            backgroundColor: kCard,
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: FilledButton.icon(
                          onPressed: _tearOff,
                          icon: const Icon(
                            Icons.receipt_long_rounded,
                            size: 19,
                          ),
                          label: Text(L.t('tearReceipt')),
                          style: FilledButton.styleFrom(
                            backgroundColor: kOrange,
                            foregroundColor: Colors.white,
                            padding: const EdgeInsets.symmetric(vertical: 16),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    L.t('receiptPrintNote'),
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

  /// Metallic printer bar with the black serrated slot (reel signature).
  Widget _printerSlot() => Container(
        width: 330,
        height: 44,
        margin: const EdgeInsets.only(bottom: 2),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(16),
          gradient: const LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [Color(0xFFF4F4F6), Color(0xFFD9DADE), Color(0xFFB9BBC2)],
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withValues(alpha: 0.18),
              blurRadius: 18,
              offset: const Offset(0, 8),
            ),
          ],
        ),
        child: Center(
          child: Container(
            height: 13,
            margin: const EdgeInsets.symmetric(horizontal: 16),
            decoration: BoxDecoration(
              color: const Color(0xFF14161C),
              borderRadius: BorderRadius.circular(7),
            ),
            child: CustomPaint(
              painter: _SlotTeethPainter(),
              size: const Size(double.infinity, 13),
            ),
          ),
        ),
      );

  Widget _paper() {
    final bill = widget.bill;
    final items = aggregateReceiptItems(widget.orders);
    final when = bill.paidAt ?? bill.createdAt;
    final branding = Api.instance.branding;
    final printing = Api.instance.printing;
    final showLogo = printing?['printShowLogo'] != false;
    final showGstin = printing?['printShowGstin'] != false;
    final showTable = printing?['printShowTableOrder'] != false;
    final watermark =
        printing?['printDuplicateWatermark'] != false && (_printCount ?? 0) > 1;
    final header = printing?['receiptHeader'] as String?;
    const ink = Color(0xFF16181D);
    const grey = Color(0xFF8A8F98);
    return ClipPath(
      clipper: _SerratedClipper(),
      child: Container(
        width: 330,
        color: Colors.white,
        padding: const EdgeInsets.fromLTRB(24, 26, 24, 26),
        child: Stack(
          children: [
            Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            Api.instance.restaurantName.toUpperCase(),
                            style: const TextStyle(
                              color: ink,
                              fontSize: 15,
                              fontWeight: FontWeight.w900,
                              letterSpacing: 1.1,
                            ),
                          ),
                          const SizedBox(height: 3),
                          Text(
                            [
                              if (showTable) 'TABLE ${widget.tableLabel}',
                              'BILL #${bill.shortId}',
                              if (bill.isPaid) L.t('paidStamp'),
                            ].join('  •  '),
                            style: TextStyle(
                              color:
                                  bill.isPaid ? const Color(0xFF16A34A) : grey,
                              fontSize: 11,
                              fontWeight: FontWeight.w800,
                              letterSpacing: 0.6,
                            ),
                          ),
                          if (header != null && header.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 3),
                              child: Text(
                                header,
                                style: const TextStyle(
                                  color: grey,
                                  fontSize: 11.5,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
                    if (showLogo && branding.logoUrl != null)
                      _logo(branding.logoUrl!),
                  ],
                ),
                const SizedBox(height: 14),
                Text(
                  rupees(bill.totalPaise),
                  style: const TextStyle(
                    color: ink,
                    fontSize: 40,
                    fontWeight: FontWeight.w900,
                    letterSpacing: -1,
                  ),
                ),
                if (when != null)
                  Text(
                    istDateTime(when),
                    style: const TextStyle(color: grey, fontSize: 11.5),
                  ),
                const _DashedLine(),
                if (items.isEmpty)
                  Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: Text(
                      L.t('receiptNoItems'),
                      textAlign: TextAlign.center,
                      style: const TextStyle(color: grey, fontSize: 12),
                    ),
                  )
                else
                  ...items.map(
                    (i) => Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Expanded(
                            child: Text(
                              '${i.quantity}X  ${i.name}',
                              style: const TextStyle(
                                color: ink,
                                fontWeight: FontWeight.w600,
                                fontSize: 13.5,
                              ),
                            ),
                          ),
                          Text(
                            rupees(i.totalPaise),
                            style: const TextStyle(
                              color: ink,
                              fontWeight: FontWeight.w700,
                              fontSize: 13.5,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                const _DashedLine(),
                _row(L.t('subtotal'), bill.subtotalPaise, ink, grey),
                if (bill.cgstPaise > 0) _row('CGST', bill.cgstPaise, ink, grey),
                if (bill.sgstPaise > 0) _row('SGST', bill.sgstPaise, ink, grey),
                const Divider(color: Color(0xFFE3E5EA), height: 22),
                Row(
                  children: [
                    Text(
                      L.t('total').toUpperCase(),
                      style: const TextStyle(
                        color: ink,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 0.8,
                        fontSize: 14,
                      ),
                    ),
                    const Spacer(),
                    Text(
                      rupees(bill.totalPaise),
                      style: const TextStyle(
                        color: ink,
                        fontWeight: FontWeight.w900,
                        fontSize: 19,
                      ),
                    ),
                  ],
                ),
                if (bill.isPaid && bill.paymentMethod != null)
                  Padding(
                    padding: const EdgeInsets.only(top: 5),
                    child: Text(
                      L.f('paidVia', {'method': bill.paymentMethod}),
                      style: const TextStyle(
                        color: Color(0xFF16A34A),
                        fontWeight: FontWeight.w800,
                        fontSize: 12.5,
                      ),
                    ),
                  ),
                const SizedBox(height: 18),
                Text(
                  (branding.receiptFooter ?? 'HAVE A NICE DAY!').toUpperCase(),
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: ink,
                    fontWeight: FontWeight.w900,
                    letterSpacing: 1.4,
                    fontSize: 12.5,
                  ),
                ),
                if (showGstin && branding.gstin != null) ...[
                  const SizedBox(height: 5),
                  Text(
                    'GSTIN: ${branding.gstin}',
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: grey, fontSize: 11),
                  ),
                ],
                const SizedBox(height: 12),
                _Barcode(seed: bill.id),
                const SizedBox(height: 5),
                Text(
                  bill.shortId,
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    color: grey,
                    fontSize: 11,
                    letterSpacing: 2,
                  ),
                ),
              ],
            ),
            if (watermark)
              Positioned.fill(
                child: Center(
                  child: Transform.rotate(
                    angle: -0.5,
                    child: Text(
                      L.t('duplicateWord'),
                      style: TextStyle(
                        color: const Color(0xFFDC2626).withValues(alpha: 0.16),
                        fontSize: 44,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 3,
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _logo(String logoUrl) {
    Widget? img;
    if (logoUrl.startsWith('data:image')) {
      try {
        img = Image.memory(
          base64Decode(logoUrl.substring(logoUrl.indexOf(',') + 1)),
          width: 44,
          height: 44,
          fit: BoxFit.contain,
          errorBuilder: (_, __, ___) => const SizedBox.shrink(),
        );
      } catch (_) {}
    } else if (logoUrl.startsWith('http')) {
      img = Image.network(
        logoUrl,
        width: 44,
        height: 44,
        fit: BoxFit.contain,
        errorBuilder: (_, __, ___) => const SizedBox.shrink(),
      );
    }
    return img ?? const SizedBox.shrink();
  }

  Widget _row(String label, int paise, Color ink, Color grey) => Padding(
        padding: const EdgeInsets.only(bottom: 6),
        child: Row(
          children: [
            Text(label, style: TextStyle(color: grey, fontSize: 13.5)),
            const Spacer(),
            Text(
              rupees(paise),
              style: TextStyle(
                color: ink,
                fontWeight: FontWeight.w700,
                fontSize: 13.5,
              ),
            ),
          ],
        ),
      );
}

class _SlotTeethPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = const Color(0xFF3A3E48);
    const tooth = 7.0;
    for (var x = 4.0; x < size.width - 4; x += tooth) {
      final path = Path()
        ..moveTo(x, size.height)
        ..lineTo(x + tooth / 2, 3)
        ..lineTo(x + tooth, size.height)
        ..close();
      canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

/// Serrated top/bottom paper edges like a torn thermal receipt.
class _SerratedClipper extends CustomClipper<Path> {
  @override
  Path getClip(Size size) {
    const tooth = 9.0;
    const depth = 5.0;
    final path = Path()..moveTo(0, depth);
    for (var x = 0.0; x < size.width; x += tooth) {
      path.lineTo(math.min(x + tooth / 2, size.width), 0);
      path.lineTo(math.min(x + tooth, size.width), depth);
    }
    path.lineTo(size.width, size.height - depth);
    for (var x = size.width; x > 0; x -= tooth) {
      path.lineTo(math.max(x - tooth / 2, 0), size.height);
      path.lineTo(math.max(x - tooth, 0), size.height - depth);
    }
    path.close();
    return path;
  }

  @override
  bool shouldReclip(covariant CustomClipper<Path> oldClipper) => false;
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
                color: const Color(0xFFD5D8DE),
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
              height: 40,
              margin: const EdgeInsets.only(right: 2),
              color: i.isEven ? const Color(0xFF16181D) : Colors.transparent,
            ),
        ],
      ),
    );
  }
}
