import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';

class KitchenScreen extends StatefulWidget {
  const KitchenScreen({super.key});
  @override
  State<KitchenScreen> createState() => _KitchenScreenState();
}

class _KitchenScreenState extends State<KitchenScreen> {
  List<Order> _orders = [];
  Map<String, String> _labels = {};
  String? _error;
  bool _loading = true;
  final Set<String> _busy = {};
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    Api.instance.liveTick.addListener(_load);
    _timer = Timer.periodic(
      const Duration(seconds: 5),
      (_) => _load(silent: true),
    );
  }

  @override
  void dispose() {
    Api.instance.liveTick.removeListener(_load);
    _timer?.cancel();
    super.dispose();
  }

  Future<void> _load({bool silent = false}) async {
    try {
      final results = await Future.wait([
        Api.instance.activeOrders(),
        Api.instance.tables(),
      ]);
      if (!mounted) return;
      final orders = results[0] as List<Order>;
      orders.sort((a, b) => a.createdAt.compareTo(b.createdAt));
      setState(() {
        _orders = orders
            .where(
              (o) => [
                'placed',
                'accepted',
                'preparing',
                'ready',
              ].contains(o.status),
            )
            .toList();
        _labels = {
          for (final t in results[1] as List<DiningTable>) t.id: t.label,
        };
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
        _loading = false;
      });
    }
  }

  String? _nextStatus(Order o) => switch (o.status) {
    'placed' => 'accepted',
    'accepted' => 'preparing',
    'preparing' => 'ready',
    'ready' => 'served',
    _ => null,
  };

  String _nextLabel(String s) => switch (s) {
    'accepted' => 'Accept karo',
    'preparing' => 'Banana shuru',
    'ready' => 'Ready hai',
    'served' => 'Serve ho gaya',
    _ => s,
  };

  bool _canAdvance(Order o, String next) {
    final role = Api.instance.staff?.role;
    if (role == 'admin') return true;
    if (['accepted', 'preparing', 'ready'].contains(next))
      return role == 'kitchen';
    if (next == 'served') return role == 'waiter';
    return false;
  }

  Future<void> _advance(Order o) async {
    final next = _nextStatus(o);
    if (next == null) return;
    setState(() => _busy.add(o.id));
    try {
      await Api.instance.setOrderStatus(o.id, next);
      await _load(silent: true);
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy.remove(o.id));
    }
  }

  Future<void> _cancel(Order o) async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Order cancel karein?'),
        content: Text(
          'Table ${_labels[o.tableId] ?? ''} ka order #${o.shortId} cancel ho jayega.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Nahi'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Ha, cancel'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    try {
      await Api.instance.setOrderStatus(o.id, 'cancelled');
      await _load(silent: true);
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading)
      return const Center(child: CircularProgressIndicator(color: kOrange));
    if (_error != null && _orders.isEmpty)
      return ErrorState(message: _error!, onRetry: _load);
    if (_orders.isEmpty) {
      return RefreshIndicator(
        color: kOrange,
        onRefresh: _load,
        child: ListView(
          children: const [
            SizedBox(height: 120),
            EmptyState(
              icon: Icons.soup_kitchen_outlined,
              title: 'Kitchen khaali hai',
              subtitle: 'Naya order aate hi yahan KOT card ban jayega. Neeche kheench ke refresh bhi kar sakte ho.',
            ),
          ],
        ),
      );
    }
    return RefreshIndicator(
      color: kOrange,
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
        itemCount: _orders.length,
        itemBuilder: (_, i) {
          final o = _orders[i];
          final next = _nextStatus(o);
          final isNew = o.status == 'placed';
          return Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: Card(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: isNew
                    ? const BorderSide(color: Color(0xFFDC2626), width: 2)
                    : BorderSide.none,
              ),
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 12,
                            vertical: 7,
                          ),
                          decoration: BoxDecoration(
                            color: kCharcoal,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            'Table ${_labels[o.tableId] ?? '?'}',
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Text(
                          '#${o.shortId}  •  ${timeAgo(o.createdAt)}',
                          style: TextStyle(
                            color: Colors.grey.shade600,
                            fontSize: 13,
                          ),
                        ),
                        const Spacer(),
                        StatusChip(status: o.status),
                      ],
                    ),
                    const Divider(height: 24),
                    ...o.items.map(
                      (item) => Padding(
                        padding: const EdgeInsets.only(bottom: 8),
                        child: Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Container(
                              width: 30,
                              height: 30,
                              decoration: BoxDecoration(
                                color: kOrange.withValues(alpha: 0.12),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Center(
                                child: Text(
                                  '${item.quantity}×',
                                  style: const TextStyle(
                                    color: kOrange,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 12),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    item.name,
                                    style: const TextStyle(
                                      fontSize: 16,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                  if (item.note != null &&
                                      item.note!.isNotEmpty)
                                    Text(
                                      'Note: ${item.note}',
                                      style: TextStyle(
                                        color: Colors.deepOrange.shade700,
                                        fontSize: 13,
                                        fontStyle: FontStyle.italic,
                                      ),
                                    ),
                                ],
                              ),
                            ),
                            Text(
                              rupees(item.totalPaise),
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const Divider(height: 20),
                    Row(
                      children: [
                        Text(
                          'Total ${rupees(o.totalPaise)}',
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 15,
                          ),
                        ),
                        const Spacer(),
                        if (o.status == 'placed' || o.status == 'accepted')
                          TextButton(
                            onPressed: _busy.contains(o.id)
                                ? null
                                : () => _cancel(o),
                            child: const Text(
                              'Cancel',
                              style: TextStyle(color: Colors.red),
                            ),
                          ),
                        if (next != null && _canAdvance(o, next))
                          FilledButton.icon(
                            onPressed: _busy.contains(o.id)
                                ? null
                                : () => _advance(o),
                            icon: _busy.contains(o.id)
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      color: Colors.white,
                                      strokeWidth: 2,
                                    ),
                                  )
                                : const Icon(Icons.arrow_forward, size: 18),
                            label: Text(_nextLabel(next)),
                          )
                        else if (next != null)
                          Text(
                            '${_nextLabel(next)} — dusra role karega',
                            style: TextStyle(
                              color: Colors.grey.shade600,
                              fontSize: 12,
                            ),
                          ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          );
        },
      ),
    );
  }
}
