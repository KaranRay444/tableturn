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
    if (_loading) return const LoadingCards();
    if (_error != null && _tables.isEmpty) {
      return ErrorState(message: _error!, onRetry: _load);
    }
    final occupied = _tables.where((t) => t.occupied).length;
    final newOrders = _active.where((o) => o.status == 'placed').length;
    final cooking = _active
        .where((o) => o.status == 'accepted' || o.status == 'preparing')
        .length;
    final ready = _active.where((o) => o.status == 'ready').length;
    final tableLabel = {for (final t in _tables) t.id: t.label};
    final role = Api.instance.staff?.role ?? '';

    return RefreshIndicator(
      color: kInk,
      backgroundColor: Colors.white,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
        children: [
          FadeSlideIn(
            child: GreetingHeader(
              title: 'Hi, ${Api.instance.restaurantName}',
              subtitle: role.isEmpty ? 'TableTurn staff' : 'Role: $role',
              actions: [
                CircleIconButton(
                  icon: Icons.notifications_none_rounded,
                  badge: newOrders,
                  onTap: () => widget.goTab(1),
                ),
                const SizedBox(width: 10),
                CircleIconButton(
                  icon: Icons.refresh_rounded,
                  dark: true,
                  onTap: () => Api.instance.liveTick.value++,
                ),
              ],
            ),
          ),
          const SizedBox(height: 20),
          const FadeSlideIn(
            index: 1,
            child: TwoToneHeadline(black: 'Good food, ', grey: 'made fresh'),
          ),
          const SizedBox(height: 18),
          FadeSlideIn(
            index: 2,
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Icon(
                          Icons.payments_outlined,
                          size: 18,
                          color: kGreyText,
                        ),
                        const SizedBox(width: 7),
                        Text(
                          'Aaj ki kamai  •  ${_summary?.date ?? ''}',
                          style: const TextStyle(
                            color: kGreyText,
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    if (_summary == null)
                      const Text(
                        '—',
                        style: TextStyle(
                          fontSize: 38,
                          fontWeight: FontWeight.w900,
                          letterSpacing: -0.8,
                        ),
                      )
                    else
                      AnimatedMoney(
                        paise: _summary!.revenuePaise,
                        style: const TextStyle(
                          fontSize: 38,
                          fontWeight: FontWeight.w900,
                          letterSpacing: -0.8,
                        ),
                      ),
                    const SizedBox(height: 14),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        _pill(
                          Icons.receipt_long_rounded,
                          '${_summary?.billsPaid ?? 0} bills paid',
                        ),
                        _pill(
                          Icons.payments_outlined,
                          'Cash ${rupees(_summary?.cashPaise ?? 0)}',
                        ),
                        _pill(
                          Icons.credit_card_rounded,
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
            ),
          ),
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: FadeSlideIn(
                  index: 3,
                  child: _statCard(
                    Icons.table_restaurant_rounded,
                    occupied,
                    '/${_tables.length}',
                    'Tables occupied',
                    () => widget.goTab(2),
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FadeSlideIn(
                  index: 4,
                  child: _statCard(
                    Icons.notifications_active_rounded,
                    newOrders,
                    '',
                    'New orders',
                    () => widget.goTab(1),
                    accent: const Color(0xFFDC2626),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: FadeSlideIn(
                  index: 5,
                  child: _statCard(
                    Icons.soup_kitchen_rounded,
                    cooking,
                    '',
                    'Kitchen me ban raha',
                    () => widget.goTab(1),
                    accent: kAmber,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: FadeSlideIn(
                  index: 6,
                  child: _statCard(
                    Icons.room_service_rounded,
                    ready,
                    '',
                    'Ready to serve',
                    () => widget.goTab(1),
                    accent: const Color(0xFF16A34A),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 24),
          const FadeSlideIn(
            index: 7,
            child: TwoToneHeadline(
              black: 'Live orders, ',
              grey: 'abhi ke',
              size: 20,
            ),
          ),
          const SizedBox(height: 12),
          if (_active.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(8),
                child: EmptyState(
                  icon: Icons.restaurant_menu_rounded,
                  title: 'Abhi koi live order nahi',
                  subtitle:
                      'Guest QR scan karke order karega to yahan live dikhega.',
                ),
              ),
            )
          else
            ..._active.take(8).toList().asMap().entries.map((e) {
              final o = e.value;
              return Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: FadeSlideIn(
                  index: e.key,
                  child: PressScale(
                    onTap: () => widget.goTab(1),
                    child: Card(
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Row(
                          children: [
                            Container(
                              width: 48,
                              height: 48,
                              decoration: BoxDecoration(
                                color: statusColor(
                                  o.status,
                                ).withValues(alpha: 0.12),
                                shape: BoxShape.circle,
                              ),
                              child: Center(
                                child: Text(
                                  tableLabel[o.tableId] ?? '?',
                                  style: TextStyle(
                                    color: statusColor(o.status),
                                    fontWeight: FontWeight.w900,
                                    fontSize: 13,
                                  ),
                                ),
                              ),
                            ),
                            const SizedBox(width: 13),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    o.items
                                        .map((i) => '${i.quantity}× ${i.name}')
                                        .join(', '),
                                    maxLines: 2,
                                    overflow: TextOverflow.ellipsis,
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                      fontSize: 14.5,
                                    ),
                                  ),
                                  const SizedBox(height: 3),
                                  Text(
                                    '${timeAgo(o.createdAt)}  •  ${rupees(o.totalPaise)}',
                                    style: const TextStyle(
                                      color: kGreyText,
                                      fontSize: 12.5,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            StatusChip(status: o.status),
                          ],
                        ),
                      ),
                    ),
                  ),
                ),
              );
            }),
          if (_summary != null && _summary!.topItems.isNotEmpty) ...[
            const SizedBox(height: 16),
            const TwoToneHeadline(
              black: 'Aaj ke top items, ',
              grey: 'best sellers',
              size: 20,
            ),
            const SizedBox(height: 12),
            Card(
              child: Column(
                children: _summary!.topItems.asMap().entries.map((e) {
                  final name = e.value['name'] as String;
                  return Padding(
                    padding: const EdgeInsets.fromLTRB(14, 10, 16, 10),
                    child: Row(
                      children: [
                        FoodVisual(name: name, category: '', size: 46),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                name,
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                '${e.value['quantity']} sold',
                                style: const TextStyle(
                                  color: kGreyText,
                                  fontSize: 12.5,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Text(
                          rupees(
                            ((e.value['revenuePaise'] as num?) ?? 0).toInt(),
                          ),
                          style: const TextStyle(fontWeight: FontWeight.w900),
                        ),
                      ],
                    ),
                  );
                }).toList(),
              ),
            ),
          ],
        ],
      ),
    );
  }

  Widget _pill(IconData icon, String text) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
    decoration: BoxDecoration(
      color: kCream,
      borderRadius: BorderRadius.circular(999),
    ),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(icon, size: 15, color: kInk),
        const SizedBox(width: 6),
        Text(
          text,
          style: const TextStyle(fontSize: 12, fontWeight: FontWeight.w700),
        ),
      ],
    ),
  );

  Widget _statCard(
    IconData icon,
    int value,
    String suffix,
    String label,
    VoidCallback onTap, {
    Color accent = kInk,
  }) => PressScale(
    onTap: onTap,
    child: Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: accent == kInk
                    ? kInk
                    : accent.withValues(alpha: 0.13),
                shape: BoxShape.circle,
              ),
              child: Icon(
                icon,
                color: accent == kInk ? Colors.white : accent,
                size: 22,
              ),
            ),
            const SizedBox(height: 13),
            Row(
              crossAxisAlignment: CrossAxisAlignment.baseline,
              textBaseline: TextBaseline.alphabetic,
              children: [
                AnimatedCount(
                  value: value,
                  format: (v) => '$v',
                  style: const TextStyle(
                    fontSize: 27,
                    fontWeight: FontWeight.w900,
                    letterSpacing: -0.5,
                  ),
                ),
                if (suffix.isNotEmpty)
                  Text(
                    suffix,
                    style: const TextStyle(
                      color: kGreyText,
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: 2),
            Text(
              label,
              style: const TextStyle(color: kGreyText, fontSize: 12.5),
            ),
          ],
        ),
      ),
    ),
  );
}
