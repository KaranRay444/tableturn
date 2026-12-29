import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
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
  String _filter = 'all';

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
        'accepted' => L.t('acceptBtn'),
        'preparing' => L.t('startCooking'),
        'ready' => L.t('readyBtn'),
        'served' => L.t('servedBtn'),
        _ => s,
      };

  bool _canAdvance(Order o, String next) {
    final role = Api.instance.staff?.role;
    if (role == 'admin') return true;
    if (['accepted', 'preparing', 'ready'].contains(next)) {
      return role == 'kitchen';
    }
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
      if (mounted && (next == 'accepted' || next == 'served')) {
        await showSuccessBox(
          context,
          title: next == 'accepted' ? L.t('orderAccepted') : L.t('servedBtn'),
          subtitle:
              '${L.t('table')} ${_labels[o.tableId] ?? ''}  •  #${o.shortId}',
        );
      }
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy.remove(o.id));
    }
  }

  Future<void> _cancel(Order o) async {
    final reason = await showCancelReasonSheet(context);
    if (reason == null) return;
    setState(() => _busy.add(o.id));
    try {
      await Api.instance.setOrderStatus(
        o.id,
        'cancelled',
        cancelReason: reason,
      );
      await _load(silent: true);
      if (mounted) showSnack(context, L.t('cancelDone'));
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy.remove(o.id));
    }
  }

  List<Order> get _visible => switch (_filter) {
        'new' => _orders.where((o) => o.status == 'placed').toList(),
        'cooking' => _orders
            .where((o) => o.status == 'accepted' || o.status == 'preparing')
            .toList(),
        'ready' => _orders.where((o) => o.status == 'ready').toList(),
        _ => _orders,
      };

  @override
  Widget build(BuildContext context) {
    if (_loading) return const LoadingCards();
    if (_error != null && _orders.isEmpty) {
      return ErrorState(message: _error!, onRetry: _load);
    }
    final visible = _visible;
    return RefreshIndicator(
      color: kInk,
      backgroundColor: kCard,
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
        children: [
          FadeSlideIn(
            child: GreetingHeader(
              title: L.t('kitchenBoard'),
              subtitle: L.f('liveRunning', {'n': _orders.length}),
              actions: [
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
              black: L.t('freshOrders'),
              grey: L.t('hotHot'),
            ),
          ),
          const SizedBox(height: 16),
          FadeSlideIn(
            index: 2,
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  _filterTile(
                    'all',
                    Icons.grid_view_rounded,
                    L.t('all'),
                    _orders.length,
                  ),
                  _filterTile(
                    'new',
                    Icons.notifications_active_rounded,
                    L.t('newFilter'),
                    _orders.where((o) => o.status == 'placed').length,
                  ),
                  _filterTile(
                    'cooking',
                    Icons.soup_kitchen_rounded,
                    L.t('cookingFilter'),
                    _orders
                        .where(
                          (o) =>
                              o.status == 'accepted' || o.status == 'preparing',
                        )
                        .length,
                  ),
                  _filterTile(
                    'ready',
                    Icons.room_service_rounded,
                    L.t('readyFilter'),
                    _orders.where((o) => o.status == 'ready').length,
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 18),
          if (visible.isEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 60),
              child: EmptyState(
                icon: Icons.soup_kitchen_outlined,
                title: L.t('kitchenEmpty'),
                subtitle: L.t('kitchenEmptySub'),
              ),
            )
          else
            ...visible.asMap().entries.map((e) {
              final o = e.value;
              return Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: FadeSlideIn(
                  index: e.key,
                  child: _orderCard(o, queuePos: _orders.indexOf(o) + 1),
                ),
              );
            }),
        ],
      ),
    );
  }

  /// Category-tile style filter: selected = black tile, white icon.
  Widget _filterTile(String key, IconData icon, String label, int count) {
    final selected = _filter == key;
    return Padding(
      padding: const EdgeInsets.only(right: 14),
      child: PressScale(
        onTap: () => setState(() => _filter = key),
        child: Column(
          children: [
            AnimatedContainer(
              duration: const Duration(milliseconds: 320),
              curve: Curves.easeOutCubic,
              width: 62,
              height: 62,
              decoration: BoxDecoration(
                color: selected ? kAccent : kCard,
                borderRadius: BorderRadius.circular(20),
                border: selected ? null : Border.all(color: kCardBorder),
              ),
              child: Stack(
                alignment: Alignment.center,
                children: [
                  Icon(icon, size: 26, color: selected ? kOnAccent : kInk),
                  if (count > 0)
                    Positioned(
                      top: 6,
                      right: 6,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 5,
                          vertical: 1,
                        ),
                        decoration: BoxDecoration(
                          color: selected ? kOnAccent : kAccent,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '$count',
                          style: TextStyle(
                            color: selected ? kAccent : kCard,
                            fontSize: 10,
                            fontWeight: FontWeight.w900,
                          ),
                        ),
                      ),
                    ),
                ],
              ),
            ),
            const SizedBox(height: 7),
            Text(
              label,
              style: TextStyle(
                fontSize: 12.5,
                fontWeight: selected ? FontWeight.w800 : FontWeight.w500,
                color: selected ? kInk : kGreyText,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _orderCard(Order o, {int queuePos = 0}) {
    final next = _nextStatus(o);
    final isNew = o.status == 'placed';
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: isNew
            ? const BorderSide(color: Color(0xFFDC2626), width: 1.6)
            : BorderSide(color: kCardBorder),
      ),
      child: Padding(
        padding: const EdgeInsets.all(17),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 13,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: kAccent,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    '${L.t('table')} ${_labels[o.tableId] ?? '?'}',
                    style: TextStyle(
                      color: kOnAccent,
                      fontWeight: FontWeight.w800,
                      fontSize: 13,
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '${queuePos > 0 ? '${L.f('queuePos', {
                            'n': queuePos
                          })}  •  ' : ''}'
                    '#${o.shortId}  •  ${timeAgo(o.createdAt)}'
                    '${_orders.where((x) => x.tableId == o.tableId).length > 1 ? '\n${L.f('sameTableOrders', {
                            'n': _orders
                                .where((x) => x.tableId == o.tableId)
                                .length
                          })}' : ''}',
                    style: TextStyle(color: kGreyText, fontSize: 12.5),
                  ),
                ),
                StatusChip(status: o.status),
              ],
            ),
            const Divider(height: 26),
            ...o.items.map(
              (item) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.center,
                  children: [
                    FoodVisual(name: item.name, category: '', size: 42),
                    const SizedBox(width: 11),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 4,
                      ),
                      decoration: BoxDecoration(
                        color: kSoft,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Text(
                        '${item.quantity}×',
                        style: const TextStyle(
                          fontWeight: FontWeight.w900,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            item.name,
                            style: const TextStyle(
                              fontSize: 15.5,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (item.note != null && item.note!.isNotEmpty)
                            Text(
                              '${L.t('note')}: ${item.note}',
                              style: const TextStyle(
                                color: Color(0xFFC2410C),
                                fontSize: 12.5,
                                fontStyle: FontStyle.italic,
                              ),
                            ),
                        ],
                      ),
                    ),
                    Text(
                      rupees(item.totalPaise),
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                  ],
                ),
              ),
            ),
            const Divider(height: 22),
            Row(
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      L.t('total'),
                      style: TextStyle(color: kGreyText, fontSize: 11.5),
                    ),
                    AnimatedMoney(
                      paise: o.totalPaise,
                      style: const TextStyle(
                        fontWeight: FontWeight.w900,
                        fontSize: 17,
                      ),
                    ),
                  ],
                ),
                const Spacer(),
                if ((o.status == 'placed' || o.status == 'accepted') &&
                    [
                      'waiter',
                      'cashier',
                      'admin',
                    ].contains(Api.instance.staff?.role))
                  TextButton(
                    onPressed: _busy.contains(o.id) ? null : () => _cancel(o),
                    child: Text(
                      L.t('cancel'),
                      style: const TextStyle(color: Color(0xFFDC2626)),
                    ),
                  ),
                if (next != null && _canAdvance(o, next))
                  PressScale(
                    child: FilledButton.icon(
                      onPressed:
                          _busy.contains(o.id) ? null : () => _advance(o),
                      icon: AnimatedSwitcher(
                        duration: const Duration(milliseconds: 220),
                        child: _busy.contains(o.id)
                            ? SizedBox(
                                key: const ValueKey('busy'),
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  color: kOnAccent,
                                  strokeWidth: 2,
                                ),
                              )
                            : const Icon(
                                Icons.arrow_forward_rounded,
                                size: 18,
                                key: ValueKey('go'),
                              ),
                      ),
                      label: AnimatedSwitcher(
                        duration: const Duration(milliseconds: 220),
                        child: Text(_nextLabel(next), key: ValueKey(next)),
                      ),
                    ),
                  )
                else if (next != null)
                  Text(
                    L.f('otherRole', {'action': _nextLabel(next)}),
                    style: TextStyle(color: kGreyText, fontSize: 12),
                  ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
