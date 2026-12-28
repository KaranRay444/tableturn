import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:qr_flutter/qr_flutter.dart';

import '../api.dart';
import '../platform.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';

class QrScreen extends StatefulWidget {
  const QrScreen({super.key});
  @override
  State<QrScreen> createState() => _QrScreenState();
}

class _QrScreenState extends State<QrScreen> {
  List<DiningTable> _tables = [];
  String? _error;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final tables = await Api.instance.tables();
      if (!mounted) return;
      setState(() {
        _tables = tables;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  Future<void> _printAll() async {
    try {
      final cards = <Map<String, Object>>[];
      for (final t in _tables) {
        final qr = await QrPainter(
          data: Api.instance.guestUrl(t),
          version: QrVersions.auto,
          gapless: true,
        ).toImageData(700);
        if (qr != null) {
          cards.add({'label': t.label, 'png': qr.buffer.asUint8List()});
        }
      }
      await Platform.printQrSheet(Api.instance.restaurantName, cards);
    } catch (e) {
      if (mounted) showSnack(context, 'Print nahi hua: $e', error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const LoadingCards();
    if (_error != null && _tables.isEmpty) {
      return ErrorState(message: _error!, onRetry: _load);
    }
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _tables.isEmpty ? null : _printAll,
        icon: const Icon(Icons.print_rounded),
        label: const Text(
          'Sab QR print',
          style: TextStyle(fontWeight: FontWeight.w800),
        ),
      ),
      body: RefreshIndicator(
        color: kInk,
        backgroundColor: Colors.white,
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 14, 18, 100),
          children: [
            FadeSlideIn(
              child: GreetingHeader(
                title: 'Table QR codes',
                subtitle: '${_tables.length} tables ke permanent QR',
                actions: [
                  CircleIconButton(
                    icon: Icons.refresh_rounded,
                    dark: true,
                    onTap: _load,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 20),
            const FadeSlideIn(
              index: 1,
              child: TwoToneHeadline(
                black: 'Scan karo, ',
                grey: 'order karo',
              ),
            ),
            const SizedBox(height: 18),
            FadeSlideIn(
              index: 2,
              child: Card(
                child: Padding(
                  padding: const EdgeInsets.all(17),
                  child: Row(
                    children: [
                      Container(
                        width: 50,
                        height: 50,
                        decoration: const BoxDecoration(
                          color: kInk,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.qr_code_2_rounded,
                          color: Colors.white,
                          size: 25,
                        ),
                      ),
                      const SizedBox(width: 14),
                      const Expanded(
                        child: Text(
                          'Har table ka apna permanent QR hai. Print karke table par chipka do — bill ke baad bhi wahi QR chalega. QR sirf tab change karo jab leak/misuse ho.',
                          style: TextStyle(
                            fontWeight: FontWeight.w600,
                            fontSize: 13,
                            height: 1.35,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 16),
            ..._tables.asMap().entries.map(
              (e) => Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: FadeSlideIn(
                  index: e.key % 8,
                  child: _QrCard(table: e.value, onChanged: _load),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _QrCard extends StatefulWidget {
  final DiningTable table;
  final VoidCallback onChanged;
  const _QrCard({required this.table, required this.onChanged});
  @override
  State<_QrCard> createState() => _QrCardState();
}

class _QrCardState extends State<_QrCard> {
  final _key = GlobalKey();
  bool _busy = false;

  Future<void> _share() async {
    try {
      final boundary =
          _key.currentContext!.findRenderObject() as RenderRepaintBoundary;
      final image = await boundary.toImage(pixelRatio: 3);
      final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
      await Platform.sharePng(
        bytes!.buffer.asUint8List(),
        'tableturn-${widget.table.label}-qr.png',
        '${Api.instance.restaurantName} — Table ${widget.table.label} QR. Scan karke order karo: ${Api.instance.guestUrl(widget.table)}',
      );
    } catch (e) {
      if (mounted) showSnack(context, 'Share nahi hua: $e', error: true);
    }
  }

  Future<void> _rotate() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text('Table ${widget.table.label} ka QR change karein?'),
        content: const Text(
          'Purana printed QR turant band ho jayega. Naya QR print karke chipkana padega. Sirf leak/misuse par karo.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Nahi'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Ha, change karo'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    setState(() => _busy = true);
    try {
      await Api.instance.rotateQr(widget.table.id);
      widget.onChanged();
      if (mounted) {
        showSnack(context, 'QR change ho gaya. Naya QR print kar lo.');
      }
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.table;
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(28),
        side: const BorderSide(color: kCardBorder),
      ),
      child: Padding(
        padding: const EdgeInsets.all(17),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            RepaintBoundary(
              key: _key,
              child: Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(22),
                  border: Border.all(color: kCardBorder, width: 1.4),
                ),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(
                      'Table ${t.label}',
                      style: const TextStyle(
                        fontWeight: FontWeight.w900,
                        fontSize: 15,
                      ),
                    ),
                    const SizedBox(height: 7),
                    QrImageView(
                      data: Api.instance.guestUrl(t),
                      size: 118,
                      backgroundColor: Colors.white,
                    ),
                    const SizedBox(height: 7),
                    const Text(
                      'Scan to order',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w800,
                        color: kInk,
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(width: 16),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Table ${t.label}',
                    style: const TextStyle(
                      fontSize: 20,
                      fontWeight: FontWeight.w900,
                      letterSpacing: -0.3,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    Api.instance.guestUrl(t),
                    style: const TextStyle(color: kGreyText, fontSize: 11),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 15),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      PressScale(
                        child: FilledButton.icon(
                          onPressed: _share,
                          icon: const Icon(Icons.share_rounded, size: 17),
                          label: const Text('Share / Print'),
                        ),
                      ),
                      if (Api.instance.staff?.isAdmin ?? false)
                        OutlinedButton.icon(
                          onPressed: _busy ? null : _rotate,
                          icon: const Icon(
                            Icons.autorenew_rounded,
                            size: 17,
                            color: Color(0xFFDC2626),
                          ),
                          label: const Text(
                            'QR change',
                            style: TextStyle(color: Color(0xFFDC2626)),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
