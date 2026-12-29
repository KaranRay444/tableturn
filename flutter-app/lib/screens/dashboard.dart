import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'reports.dart';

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
  // Malik (admin) overview extras — real API data only, null = not loaded.
  SalesReport? _month;
  SalesReport? _week;
  int? _claimsWaiting;
  List<ChecklistItem> _checklist = [];
  String? _error;
  bool _loading = true;
  Timer? _timer;

  bool get _isAdmin => Api.instance.staff?.isAdmin ?? false;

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
      if (_isAdmin) await _loadMalik(results[0] as List<DiningTable>);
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

  /// Admin-only aggregates: month sale, 7-day bars, claims waiting,
  /// setup checklist. Each call fails soft — the rest still shows.
  Future<void> _loadMalik(List<DiningTable> tables) async {
    final today = istDateDaysAgo(0);
    try {
      _month = await Api.instance.salesReport(istMonthStart(), today);
    } catch (_) {}
    try {
      _week = await Api.instance.salesReport(istDateDaysAgo(6), today);
    } catch (_) {}
    try {
      _claimsWaiting = (await Api.instance.paymentClaims()).length;
    } catch (_) {}
    var menuCount = 0;
    try {
      menuCount = (await Api.instance.menu()).length;
    } catch (_) {}
    PaymentSettings? pay;
    try {
      pay = await Api.instance.fetchPaymentSettings();
    } catch (_) {}
    await Api.instance.fetchBranding();
    final staffCount = await Api.instance.memberCount();
    _checklist = buildChecklist(
      tableCount: tables.length,
      menuCount: menuCount,
      upiReady: pay?.upiReady ?? (Api.instance.paymentMethods['upi'] ?? false),
      brandingSet: Api.instance.branding.isSet,
      staffCount: staffCount,
      isOpen: Api.instance.isOpen,
    );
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
    final pending = _active
        .where((o) => o.status != 'served' && o.status != 'cancelled')
        .length;
    final tableLabel = {for (final t in _tables) t.id: t.label};
    final role = Api.instance.staff?.role ?? '';

    return RefreshIndicator(
      color: kAccent,
      backgroundColor: kCard,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
        children: [
          FadeSlideIn(
            child: GreetingHeader(
              title: L.f('hiName', {'name': Api.instance.restaurantName}),
              subtitle:
                  role.isEmpty ? L.t('staffApp') : '${L.t('role')}: $role',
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
          FadeSlideIn(
            index: 1,
            child: TwoToneHeadline(
              black: _isAdmin ? L.t('malikDash') : L.t('goodFood'),
              grey: _isAdmin ? L.t('salesWord') : L.t('madeFresh'),
            ),
          ),
          const SizedBox(height: 14),
          const SubscriptionBanner(),
          FadeSlideIn(
            index: 2,
            child: OpenStatusBanner(onChanged: () => _load(silent: true)),
          ),
          const SizedBox(height: 14),
          FadeSlideIn(index: 2, child: _todayCard()),
          if (_isAdmin) ...[
            const SizedBox(height: 14),
            FadeSlideIn(index: 3, child: _malikRow(pending)),
            if (_week != null) ...[
              const SizedBox(height: 14),
              FadeSlideIn(index: 4, child: _weekBars()),
            ],
            if (Api.instance.subscription != null) ...[
              const SizedBox(height: 14),
              FadeSlideIn(index: 5, child: _subscriptionCard()),
            ],
            if (_checklist.isNotEmpty) ...[
              const SizedBox(height: 14),
              FadeSlideIn(index: 6, child: _checklistCard()),
            ],
            const SizedBox(height: 14),
            FadeSlideIn(
              index: 7,
              child: PressScale(
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                      builder: (_) => const ReportsScreen()),
                ),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(17),
                    child: Row(
                      children: [
                        Container(
                          width: 46,
                          height: 46,
                          decoration: BoxDecoration(
                            color: kAccent,
                            shape: BoxShape.circle,
                          ),
                          child: Icon(
                            Icons.bar_chart_rounded,
                            color: kOnAccent,
                            size: 23,
                          ),
                        ),
                        const SizedBox(width: 13),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                L.t('reports'),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w900,
                                  fontSize: 16,
                                ),
                              ),
                              Text(
                                L.t('reportsSub'),
                                style:
                                    TextStyle(color: kGreyText, fontSize: 12.5),
                              ),
                            ],
                          ),
                        ),
                        Icon(Icons.chevron_right_rounded, color: kGreyText),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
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
          const SizedBox(height: 24),
          FadeSlideIn(
            index: 7,
            child: TwoToneHeadline(
              black: L.t('liveOrders'),
              grey: L.t('rightNow'),
              size: 20,
            ),
          ),
          const SizedBox(height: 12),
          if (_active.isEmpty)
            Card(
              child: Padding(
                padding: const EdgeInsets.all(8),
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
                                    style: TextStyle(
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
                                style: const TextStyle(
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              Text(
                                L.f('sold', {'n': e.value['quantity']}),
                                style: TextStyle(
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

  Widget _todayCard() => Card(
        child: Padding(
          padding: const EdgeInsets.all(20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Icon(Icons.payments_outlined, size: 18, color: kGreyText),
                  const SizedBox(width: 7),
                  Text(
                    '${L.t('todayEarning')}  •  ${_summary?.date ?? ''}',
                    style: TextStyle(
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
                    L.f('billsPaid', {'n': _summary?.billsPaid ?? 0}),
                  ),
                  _pill(
                    Icons.shopping_bag_outlined,
                    '${_summary?.ordersPlaced ?? 0} ${L.t('ordersWord')}',
                  ),
                  _pill(
                    Icons.payments_outlined,
                    L.f('cashAmt', {'amt': rupees(_summary?.cashPaise ?? 0)}),
                  ),
                  _pill(
                    Icons.credit_card_rounded,
                    L.f('onlineAmt',
                        {'amt': rupees(_summary?.onlinePaise ?? 0)}),
                  ),
                  _pill(
                    Icons.shopping_bag_outlined,
                    L.f('avgBill',
                        {'amt': rupees(_summary?.avgBillPaise ?? 0)}),
                  ),
                ],
              ),
            ],
          ),
        ),
      );

  /// Month sale + pending orders + claims waiting (malik only).
  Widget _malikRow(int pending) => Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            flex: 3,
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      L.t('monthSale'),
                      style: TextStyle(
                        color: kGreyText,
                        fontSize: 12.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    _month == null
                        ? const Text(
                            '—',
                            style: TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w900,
                            ),
                          )
                        : AnimatedMoney(
                            paise: _month!.revenuePaise,
                            style: const TextStyle(
                              fontSize: 24,
                              fontWeight: FontWeight.w900,
                              letterSpacing: -0.5,
                            ),
                          ),
                    if (_month != null)
                      Text(
                        L.f('monthSaleSub', {
                          'b': _month!.billsPaid,
                          'o': _month!.ordersPlaced,
                        }),
                        style: TextStyle(color: kGreyText, fontSize: 12),
                      ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            flex: 2,
            child: Column(
              children: [
                _miniStat(
                  Icons.hourglass_top_rounded,
                  pending,
                  L.t('pendingOrders'),
                  () => widget.goTab(1),
                ),
                const SizedBox(height: 12),
                _miniStat(
                  Icons.verified_user_outlined,
                  _claimsWaiting ?? 0,
                  L.t('claimsWaiting'),
                  () => widget.goTab(2),
                  alert: (_claimsWaiting ?? 0) > 0,
                ),
              ],
            ),
          ),
        ],
      );

  Widget _miniStat(
    IconData icon,
    int value,
    String label,
    VoidCallback onTap, {
    bool alert = false,
  }) =>
      PressScale(
        onTap: onTap,
        child: Card(
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(24),
            side: BorderSide(
              color: alert ? const Color(0xFFDC2626) : kCardBorder,
              width: alert ? 1.6 : 1,
            ),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 11),
            child: Row(
              children: [
                Icon(
                  icon,
                  size: 20,
                  color: alert ? const Color(0xFFDC2626) : kInk,
                ),
                const SizedBox(width: 9),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        '$value',
                        style: const TextStyle(
                          fontSize: 18,
                          fontWeight: FontWeight.w900,
                          height: 1.1,
                        ),
                      ),
                      Text(
                        label,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(color: kGreyText, fontSize: 11),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      );

  /// 7-day sales bars from /reports/sales daily rows.
  Widget _weekBars() {
    final daily = _week!.daily;
    final maxRev = daily.fold(0, (m, d) => math.max(m, d.revenuePaise));
    const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TwoToneHeadline(
              black: L.t('last7Days'),
              grey: L.t('salesWord'),
              size: 18,
            ),
            const SizedBox(height: 16),
            SizedBox(
              height: 118,
              child: Row(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  for (final d in daily)
                    Expanded(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          Text(
                            d.revenuePaise == 0 ? '' : rupees(d.revenuePaise),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: TextStyle(
                              fontSize: 9.5,
                              fontWeight: FontWeight.w800,
                              color: kGreyText,
                            ),
                          ),
                          const SizedBox(height: 4),
                          TweenAnimationBuilder<double>(
                            tween: Tween(
                              begin: 0,
                              end: maxRev == 0
                                  ? 0.04
                                  : math.max(0.04, d.revenuePaise / maxRev),
                            ),
                            duration: const Duration(milliseconds: 700),
                            curve: Curves.easeOutCubic,
                            builder: (_, f, __) => Container(
                              width: 22,
                              height: 72 * f,
                              decoration: BoxDecoration(
                                color: d.date == istDateDaysAgo(0)
                                    ? kOrange
                                    : kAccent,
                                borderRadius: BorderRadius.circular(7),
                              ),
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text(
                            dayNames[
                                (DateTime.tryParse(d.date)?.weekday ?? 1) - 1],
                            style: TextStyle(
                              fontSize: 10.5,
                              fontWeight: FontWeight.w700,
                              color: kGreyText,
                            ),
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _subscriptionCard() {
    final sub = Api.instance.subscription!;
    final status = sub['status'] as String? ?? '';
    final renewal = sub['renewalDate'] as String?;
    final amount = (sub['amountPaise'] as num?)?.toInt();
    final warning = sub['warning'] == true;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(17),
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(color: kSoft, shape: BoxShape.circle),
              child: Icon(
                Icons.workspace_premium_rounded,
                color: warning ? const Color(0xFFB45309) : kInk,
                size: 23,
              ),
            ),
            const SizedBox(width: 13),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    '${L.t('subscription')}  •  $status',
                    style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 15,
                    ),
                  ),
                  Text(
                    [
                      if (amount != null && amount > 0)
                        L.f('subAmount', {'amt': rupees(amount)})
                      else
                        L.t('subFree'),
                      if (renewal != null) L.f('subRenewal', {'date': renewal}),
                    ].join('  •  '),
                    style: TextStyle(color: kGreyText, fontSize: 12.5),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _checklistCard() {
    final left = _checklist.where((c) => !c.done).length;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            TwoToneHeadline(
              black: L.t('setupChecklist'),
              grey:
                  left == 0 ? L.t('setupDone') : L.f('setupLeft', {'n': left}),
              size: 18,
            ),
            const SizedBox(height: 12),
            for (final item in _checklist)
              PressScale(
                onTap:
                    item.goTab == null ? null : () => widget.goTab(item.goTab!),
                child: Padding(
                  padding: const EdgeInsets.symmetric(vertical: 6),
                  child: Row(
                    children: [
                      Container(
                        width: 26,
                        height: 26,
                        decoration: BoxDecoration(
                          color: item.done ? const Color(0xFF16A34A) : kSoft,
                          shape: BoxShape.circle,
                          border:
                              item.done ? null : Border.all(color: kCardBorder),
                        ),
                        child: Icon(
                          item.done
                              ? Icons.check_rounded
                              : Icons.arrow_forward_rounded,
                          size: 15,
                          color: item.done ? Colors.white : kGreyText,
                        ),
                      ),
                      const SizedBox(width: 11),
                      Expanded(
                        child: Text(
                          L.t(item.key),
                          style: TextStyle(
                            fontWeight: FontWeight.w700,
                            fontSize: 14,
                            color: item.done ? kGreyText : kInk,
                            decoration:
                                item.done ? TextDecoration.lineThrough : null,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _pill(IconData icon, String text) => Container(
        padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 7),
        decoration: BoxDecoration(
          color: kSoft,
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
    Color? accent,
  }) =>
      PressScale(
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
                    color: accent == null
                        ? kAccent
                        : accent.withValues(alpha: 0.13),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    icon,
                    color: accent ?? kOnAccent,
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
                        style: TextStyle(
                          color: kGreyText,
                          fontSize: 16,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                  ],
                ),
                const SizedBox(height: 2),
                Text(label, style: TextStyle(color: kGreyText, fontSize: 12.5)),
              ],
            ),
          ),
        ),
      );
}
