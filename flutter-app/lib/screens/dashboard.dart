import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';

class DashboardScreen extends StatefulWidget {
  final void Function(int tab) goTab;
  const DashboardScreen({super.key, required this.goTab});
  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  DaySummary? _summary;
  List<DiningTable> _tables = [];
  List<Order> _active = [];
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    Api.instance.liveTick.addListener(_load);
    _timer = Timer.periodic(
      const Duration(seconds: 15),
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
    if (!silent && mounted) setState(() => _loading = _summary == null);
    try {
      final results = await Future.wait([
        Api.instance.tables(),
        Api.instance.activeOrders(),
        if (Api.instance.staff?.canBill ?? false) Api.instance.daySummary(),
      ]);
      if (!mounted) return;
      setState(() {
        _tables = results[0] as List<DiningTable>;
        _active = results[1] as List<Order>;
        if (results.length > 2) _summary = results[2] as DaySummary;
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

  @override
  Widget build(BuildContext context) {
    if (_loading)
      return const Center(child: CircularProgressIndicator(color: kOrange));
    if (_error != null && _tables.isEmpty)
      return ErrorState(message: _error!, onRetry: _load);
    final occupied = _tables.where((t) => t.occupied).length;
    final newOrders = _active.where((o) => o.status == 'placed').length;
    final cooking = _active
        .where((o) => o.status == 'accepted' || o.status == 'preparing')
        .length;
    final ready = _active.where((o) => o.status == 'ready').length;
    final tableLabel = {for (final t in _tables) t.id: t.label};

    return RefreshIndicator(
      color: kOrange,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 24),
        children: [
          Container(
            padding: const EdgeInsets.all(20),
            decoration: BoxDecoration(
              gradient: const LinearGradient(
                colors: [kOrange, Color(0xFFEA580C)],
                begin: Alignment.topLeft,
                end: Alignment.bottomRight,
              ),
              borderRadius: BorderRadius.circular(22),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  Api.instance.restaurantName,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 22,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  'Aaj ki kamai  •  ${_summary?.date ?? ''}',
                  style: TextStyle(
                    color: Colors.white.withValues(alpha: 0.85),
                    fontSize: 13,
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  _summary == null ? '—' : rupees(_summary!.revenuePaise),
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 38,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    _pill(
                      Icons.receipt_long,
                      '${_summary?.billsPaid ?? 0} bills paid',
                    ),
                    _pill(
                      Icons.payments_outlined,
                      'Cash ${rupees(_summary?.cashPaise ?? 0)}',
                    ),
                    _pill(
                      Icons.credit_card,
                      'Online ${rupees(_summary?.onlinePaise ?? 0)}',
                    ),
                    _pill(
                      Icons.shopping_bag_outlined,
                      'Avg bill ${rupees(_summary?.avgBillPaise ?? 0)}',
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 16),
          Row(
            children: [
              Expanded(
                child: _statCard(
                  Icons.table_restaurant,
                  '$occupied/${_tables.length}',
                  'Tables occupied',
                  kOrange,
                  () => widget.goTab(2),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _statCard(
                  Icons.notifications_active,
                  '$newOrders',
                  'New orders',
                  const Color(0xFFDC2626),
                  () => widget.goTab(1),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: _statCard(
                  Icons.soup_kitchen,
                  '$cooking',
                  'Kitchen me ban raha',
                  kAmber,
                  () => widget.goTab(1),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: _statCard(
                  Icons.room_service,
                  '$ready',
                  'Ready to serve',
                  const Color(0xFF16A34A),
                  () => widget.goTab(1),
                ),
              ),
            ],
          ),
          const SizedBox(height: 22),
          const Text(
            'Live orders',
            style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
          ),
          const SizedBox(height: 10),
          if (_active.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(8),
                child: EmptyState(
                  icon: Icons.restaurant_menu,
                  title: 'Abhi koi live order nahi',
                  subtitle:
                      'Guest QR scan karke order karega to yahan live dikhega.',
                ),
              ),
            )
          else
            ..._active
                .take(8)
                .map(
                  (o) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: ListTile(
                        leading: CircleAvatar(
                          backgroundColor: statusColor(o.status)
                              .withValues(alpha: 0.15),
                          child: Text(
                            tableLabel[o.tableId] ?? '?',
                            style: TextStyle(
                              color: statusColor(o.status),
                              fontWeight: FontWeight.w800,
                              fontSize: 12,
                            ),
                          ),
                        ),
                        title: Text(
                          o.items
                              .map((i) => '${i.quantity}× ${i.name}')
                              .join(', '),
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          '${timeAgo(o.createdAt)}  •  ${rupees(o.totalPaise)}',
                        ),
                        trailing: StatusChip(status: o.status),
                        onTap: () => widget.goTab(1),
                      ),
                    ),
                  ),
                ),
          if (_summary != null && _summary!.topItems.isNotEmpty) ...[
            const SizedBox(height: 14),
            const Text(
              'Aaj ke top items',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 10),
            Card(
              child: Column(
                children: _summary!.topItems
                    .asMap()
                    .entries
                    .map(
                      (e) => ListTile(
                        leading: CircleAvatar(
                          backgroundColor: kOrange.withValues(alpha: 0.12),
                          child: Text(
                            '${e.key + 1}',
                            style: const TextStyle(
                              color: kOrange,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        title: Text(
                          e.value['name'] as String,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text('${e.value['quantity']} sold'),
                        trailing: Text(
                          rupees(
                            ((e.value['revenuePaise'] as num?) ?? 0).toInt(),
                          ),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                      ),
                    )
                    .toList(),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _pill(IconData icon, String text) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
    decoration: BoxDecoration(
      color: Colors.white.withValues(alpha: 0.2),
      borderRadius: BorderRadius.circular(20),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 15, color: Colors.white),
        const SizedBox(width: 6),
        Text(
          text,
          style: const TextStyle(
            color: Colors.white,
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
      ],
    ),
  );

  Widget _statCard(
    IconData icon,
    String value,
    String label,
    Color color,
    VoidCallback onTap,
  ) => Card(
    child: InkWell(
      borderRadius: BorderRadius.circular(18),
      onTap: onTap,
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(9),
              decoration: BoxDecoration(
                color: color.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: color, size: 22),
            ),
            const SizedBox(height: 12),
            Text(
              value,
              style: const TextStyle(fontSize: 26, fontWeight: FontWeight.w900),
            ),
            Text(
              label,
              style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
            ),
          ],
        ),
      ),
    ),
  );
}
