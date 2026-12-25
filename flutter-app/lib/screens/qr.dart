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
      if (mounted)
        setState(() {
          _error = e.toString();
          _loading = false;
        });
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
    if (_loading)
      return const Center(child: CircularProgressIndicator(color: kOrange));
    if (_error != null && _tables.isEmpty)
      return ErrorState(message: _error!, onRetry: _load);
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _tables.isEmpty ? null : _printAll,
        backgroundColor: kCharcoal,
        foregroundColor: Colors.white,
        icon: const Icon(Icons.print),
        label: const Text('Sab QR print'),
      ),
      body: RefreshIndicator(
        color: kOrange,
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
          children: [
            Container(
              padding: const EdgeInsets.all(16),
              decoration: BoxDecoration(
                color: kOrange.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(16),
              ),
              child: const Row(
                children: [
                  Icon(Icons.qr_code_2, color: kOrange, size: 30),
                  SizedBox(width: 12),
                  Expanded(
                    child: Text(
                      'Har table ka apna permanent QR hai. Print karke table par chipka do — bill ke baad bhi wahi QR chalega. QR sirf tab change karo jab leak/misuse ho.',
                      style: TextStyle(
                        fontWeight: FontWeight.w600,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 16),
            ..._tables.map(
              (t) => Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: _QrCard(table: t, onChanged: _load),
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
      if (mounted)
        showSnack(context, 'QR change ho gaya. Naya QR print kar lo.');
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
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            RepaintBoundary(
              key: _key,
              child: Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: kOrange.withValues(alpha: 0.4),
                    width: 1.6,
                  ),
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
                    const SizedBox(height: 6),
                    QrImageView(
                      data: Api.instance.guestUrl(t),
                      size: 118,
                      backgroundColor: Colors.white,
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Scan to order',
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: kOrange,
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
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    Api.instance.guestUrl(t),
                    style: TextStyle(color: Colors.grey.shade600, fontSize: 11),
                    maxLines: 2,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 14),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      FilledButton.icon(
                        onPressed: _share,
                        icon: const Icon(Icons.share, size: 17),
                        label: const Text('Share / Print'),
                      ),
                      if (Api.instance.staff?.isAdmin ?? false)
                        OutlinedButton.icon(
                          onPressed: _busy ? null : _rotate,
                          icon: const Icon(
                            Icons.autorenew,
                            size: 17,
                            color: Colors.red,
                          ),
                          label: const Text(
                            'QR change',
                            style: TextStyle(color: Colors.red),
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
