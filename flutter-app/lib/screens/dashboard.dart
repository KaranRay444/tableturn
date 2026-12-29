import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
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
      try {
        await Api.instance.fetchSubscription();
      } catch (_) {}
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
        padding: EdgeInsets.fromLTRB(18, 14, 18, 28),
        children: [
          FadeSlideIn(
            child: GreetingHeader(
              title: L.f('hiName', {'name': Api.instance.restaurantName}),
              subtitle: role.isEmpty
                  ? L.t('staffApp')
                  : '${L.t('role')}: $role',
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
          SizedBox(height: 20),
          FadeSlideIn(
            index: 1,
            child: TwoToneHeadline(
              black: L.t('goodFood'),
              grey: L.t('madeFresh'),
            ),
          ),
          const SizedBox(height: 14),
          const SubscriptionBanner(),
          FadeSlideIn(
            index: 2,
            child: OpenStatusBanner(onChanged: () => _load(silent: true)),
          ),
          const SizedBox(height: 14),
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
                        Icon(
                          Icons.payments_outlined,
                          size: 18,
                          color: kGreyText,
                        ),
                        SizedBox(width: 7),
                        Text(
                          '${L.t('todayEarning')}  •  ${_summary?.date ?? ''}',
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
                    SizedBox(height: 14),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: [
                        _pill(
                          Icons.receipt_long_rounded,
                          L.f('billsPaid', {'n': _summary?.billsPaid ?? 0}),
                        ),
                        _pill(
                          Icons.payments_outlined,
                          L.f('cashAmt', {
                            'amt': rupees(_summary?.cashPaise ?? 0),
                          }),
                        ),
                        _pill(
                          Icons.credit_card_rounded,
                          L.f('onlineAmt', {
                            'amt': rupees(_summary?.onlinePaise ?? 0),
                          }),
                        ),
                        _pill(
                          Icons.shopping_bag_outlined,
                          L.f('avgBill', {
                            'amt': rupees(_summary?.avgBillPaise ?? 0),
                          }),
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
                    L.t('tablesOccupied'),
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
                    L.t('newOrders'),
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
                    L.t('cookingNow'),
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
                    L.t('readyToServe'),
                    () => widget.goTab(1),
                    accent: const Color(0xFF16A34A),
                  ),
                ),
              ),
            ],
          ),
          SizedBox(height: 24),
          FadeSlideIn(
            index: 7,
            child: TwoToneHeadline(
              black: L.t('liveOrders'),
              grey: L.t('rightNow'),
              size: 20,
            ),
          ),
          SizedBox(height: 12),
          if (_active.isEmpty)
            Card(
              child: Padding(
                padding: EdgeInsets.all(8),
                child: EmptyState(
                  icon: Icons.restaurant_menu_rounded,
                  title: L.t('noLiveOrder'),
                  subtitle: L.t('noLiveOrderSub'),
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
                                color: statusColor(o.status)
                                    .withValues(alpha: 0.12),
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
            SizedBox(height: 16),
            TwoToneHeadline(
              black: L.t('topItems'),
              grey: L.t('bestSellers'),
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
                                style: TextStyle(fontWeight: FontWeight.w700),
                              ),
                              Text(
                                L.f('sold', {'n': e.value['quantity']}),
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
                color: accent == kInk ? kInk : accent.withValues(alpha: 0.13),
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
