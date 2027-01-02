import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'receipt.dart';

class TablesScreen extends StatefulWidget {
  const TablesScreen({super.key});
  @override
  State<TablesScreen> createState() => _TablesScreenState();
}

class _TablesScreenState extends State<TablesScreen> {
  List<DiningTable> _tables = [];
  List<PaymentClaim> _claims = [];
  String? _error;
  bool _loading = true;
  Timer? _timer;

  @override
  void initState() {
    super.initState();
    _load();
    Api.instance.liveTick.addListener(_load);
    _timer = Timer.periodic(
      const Duration(seconds: 10),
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
      final tables = await Api.instance.tables();
      var claims = _claims;
      if (['waiter', 'cashier', 'admin'].contains(Api.instance.staff?.role)) {
        try {
          claims = await Api.instance.paymentClaims();
        } catch (_) {}
      }
      if (!mounted) return;
      setState(() {
        _tables = tables;
        _claims = claims;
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

  bool _collectable(DiningTable t) {
    if (!t.occupied) return false;
    if (t.bill != null && !t.bill!.isPaid) return true;
    final live = t.orders.where((o) => o.status != 'cancelled').toList();
    return live.isNotEmpty && live.every((o) => o.status == 'served');
  }

  Future<void> _addTable() async {
    final ctrl = TextEditingController();
    final bulkPrefix = TextEditingController(text: 'T');
    final bulkCount = TextEditingController();
    final capacityCtrl = TextEditingController();
    final sectionCtrl = TextEditingController();
    final label = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(L.t('addTableTitle')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            TextField(
              controller: ctrl,
              autofocus: true,
              decoration: InputDecoration(hintText: L.t('tableLabelHint')),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: capacityCtrl,
                    keyboardType: TextInputType.number,
                    decoration:
                        InputDecoration(hintText: L.t('capacityHint')),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: sectionCtrl,
                    decoration:
                        InputDecoration(hintText: L.t('sectionHint')),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
            Text(
              L.t('bulkTables'),
              style: const TextStyle(fontWeight: FontWeight.w800),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: bulkPrefix,
                    decoration: InputDecoration(
                      hintText: L.t('bulkPrefixHint'),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: TextField(
                    controller: bulkCount,
                    keyboardType: TextInputType.number,
                    decoration: InputDecoration(
                      hintText: L.t('bulkCountHint'),
                    ),
                  ),
                ),
              ],
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(L.t('cancel')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, ctrl.text.trim()),
            child: Text(L.t('add')),
          ),
        ],
      ),
    );
    if (label == null) return;
    final count = int.tryParse(bulkCount.text.trim()) ?? 0;
    try {
      if (label.isEmpty && count > 0) {
        // Bulk: prefix1..prefixN via the create-table API.
        final prefix =
            bulkPrefix.text.trim().isEmpty ? 'T' : bulkPrefix.text.trim();
        var added = 0;
        var failed = 0;
        for (var i = 1; i <= count.clamp(1, 50); i++) {
          try {
            await Api.instance.createTable(
              '$prefix$i',
              capacity: int.tryParse(capacityCtrl.text.trim()),
              section: sectionCtrl.text.trim(),
            );
            added++;
          } catch (_) {
            failed++;
          }
        }
        await _load();
        if (mounted) {
          showSnack(
            context,
            failed == 0
                ? L.f('bulkDone', {'n': added})
                : L.f('bulkPartial', {'n': added, 'f': failed}),
            error: added == 0,
          );
        }
        return;
      }
      if (label.isEmpty) return;
      await Api.instance.createTable(
        label,
        capacity: int.tryParse(capacityCtrl.text.trim()),
        section: sectionCtrl.text.trim(),
      );
      await _load();
      if (mounted) {
        showSnack(context, L.f('tableAdded', {'label': label}));
      }
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    }
  }

  /// Floor card: a second device wants to join this table's session.
  /// Staff can Allow or Reject the waiting device(s).
  Widget _joinRequestCard(DiningTable t) {
    final pending = ((t.session?['pendingDeviceCount'] as num?) ?? 0).toInt();
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: const BorderSide(color: kOrange, width: 1.6),
      ),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          children: [
            Container(
              width: 46,
              height: 46,
              decoration: BoxDecoration(
                color: kOrange.withValues(alpha: 0.13),
                shape: BoxShape.circle,
              ),
              child: const Icon(
                Icons.phone_android_rounded,
                color: Color(0xFFC2410C),
                size: 23,
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    L.t('joinRequestTitle'),
                    style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 15,
                    ),
                  ),
                  Text(
                    L.f('joinRequestSub', {'label': t.label, 'n': pending}),
                    style: TextStyle(color: kGreyText, fontSize: 12.5),
                  ),
                ],
              ),
            ),
            const SizedBox(width: 10),
            OutlinedButton(
              onPressed: t.sessionId == null
                  ? null
                  : () async {
                      try {
                        await Api.instance.rejectDevice(t.sessionId!);
                        await _load(silent: true);
                        if (mounted) {
                          showSnack(context, L.t('rejectDeviceDone'));
                        }
                      } catch (e) {
                        if (mounted) {
                          showSnack(context, e.toString(), error: true);
                        }
                      }
                    },
              child: Text(L.t('rejectWord')),
            ),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: t.sessionId == null
                  ? null
                  : () async {
                      try {
                        await Api.instance.allowDevice(t.sessionId!);
                        await _load(silent: true);
                        if (mounted) {
                          showSnack(context, L.t('allowDeviceDone'));
                        }
                      } catch (e) {
                        if (mounted) {
                          showSnack(context, e.toString(), error: true);
                        }
                      }
                    },
              child: Text(L.t('allowWord')),
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const LoadingCards();
    if (_error != null && _tables.isEmpty) {
      return ErrorState(message: _error!, onRetry: _load);
    }
    final occupied = _tables.where((t) => t.occupied).length;
    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: (Api.instance.staff?.isAdmin ?? false)
          ? FloatingActionButton.extended(
              onPressed: _addTable,
              icon: const Icon(Icons.add_rounded),
              label: const Text(
                'Table',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
            )
          : null,
      body: RefreshIndicator(
        color: kInk,
        backgroundColor: kCard,
        onRefresh: _load,
        child: CustomScrollView(
          slivers: [
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(18, 14, 18, 0),
              sliver: SliverList.list(
                children: [
                  FadeSlideIn(
                    child: GreetingHeader(
                      title: L.t('tables'),
                      subtitle: L.f('occupiedFree', {
                        'occ': occupied,
                        'free': _tables.length - occupied,
                      }),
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
                      black: L.t('pickTable'),
                      grey: L.t('liveStatus'),
                    ),
                  ),
                  const SizedBox(height: 14),
                  FadeSlideIn(
                    index: 2,
                    child: OpenStatusBanner(
                      onChanged: () => _load(silent: true),
                    ),
                  ),
                  for (final t in _tables.where(
                    (t) =>
                        ((t.session?['pendingDeviceCount'] as num?) ?? 0) > 0 &&
                        [
                          'waiter',
                          'cashier',
                          'admin',
                        ].contains(Api.instance.staff?.role),
                  )) ...[
                    const SizedBox(height: 14),
                    FadeSlideIn(
                      index: 3,
                      child: _joinRequestCard(t),
                    ),
                  ],
                  if (_claims.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    FadeSlideIn(
                      index: 3,
                      child: ClaimsCard(
                        claims: _claims,
                        onDone: () => _load(silent: true),
                      ),
                    ),
                  ],
                  const SizedBox(height: 18),
                ],
              ),
            ),
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 100),
              sliver: SliverGrid.builder(
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 2,
                  mainAxisSpacing: 14,
                  crossAxisSpacing: 14,
                  childAspectRatio: 0.60,
                ),
                itemCount: _tables.length,
                itemBuilder: (_, i) {
                  final t = _tables[i];
                  final live = t.liveOrders;
                  final readyCount =
                      live.where((o) => o.status == 'ready').length;
                  final pendingCount = live
                      .where(
                        (o) =>
                            o.status == 'placed' ||
                            o.status == 'accepted' ||
                            o.status == 'preparing',
                      )
                      .length;
                  final servedCount =
                      live.where((o) => o.status == 'served').length;
                  final statusColorT =
                      t.occupied ? kOrange : const Color(0xFF16A34A);
                  return FadeSlideIn(
                    index: i % 8,
                    child: PressScale(
                      onTap: () async {
                        await Navigator.push(
                          context,
                          PageRouteBuilder<void>(
                            transitionDuration: const Duration(
                              milliseconds: 380,
                            ),
                            pageBuilder: (_, __, ___) =>
                                TableDetailScreen(tableId: t.id),
                            transitionsBuilder: (_, anim, __, child) {
                              final curved = CurvedAnimation(
                                parent: anim,
                                curve: Curves.easeOutCubic,
                              );
                              return FadeTransition(
                                opacity: curved,
                                child: SlideTransition(
                                  position: Tween<Offset>(
                                    begin: const Offset(0.06, 0),
                                    end: Offset.zero,
                                  ).animate(curved),
                                  child: child,
                                ),
                              );
                            },
                          ),
                        );
                        _load(silent: true);
                      },
                      child: Card(
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(24),
                          side: t.occupied
                              ? const BorderSide(color: kOrange, width: 1.6)
                              : BorderSide(color: kCardBorder),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(15),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  AnimatedContainer(
                                    duration: const Duration(milliseconds: 350),
                                    curve: Curves.easeOutCubic,
                                    width: 52,
                                    height: 52,
                                    decoration: BoxDecoration(
                                      color: t.occupied ? kAccent : kSoft,
                                      shape: BoxShape.circle,
                                    ),
                                    child: Icon(
                                      Icons.table_restaurant_rounded,
                                      color: t.occupied ? kOnAccent : kInk,
                                      size: 25,
                                    ),
                                  ),
                                  const Spacer(),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 9,
                                      vertical: 5,
                                    ),
                                    decoration: BoxDecoration(
                                      color: statusColorT.withValues(
                                        alpha: 0.12,
                                      ),
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Row(
                                      mainAxisSize: MainAxisSize.min,
                                      children: [
                                        if (t.occupied)
                                          PulseDot(color: statusColorT)
                                        else
                                          Container(
                                            width: 7,
                                            height: 7,
                                            decoration: BoxDecoration(
                                              color: statusColorT,
                                              shape: BoxShape.circle,
                                            ),
                                          ),
                                        const SizedBox(width: 5),
                                        Text(
                                          t.occupied
                                              ? L.t('occupied')
                                              : L.t('free'),
                                          style: TextStyle(
                                            color: statusColorT,
                                            fontWeight: FontWeight.w800,
                                            fontSize: 12,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 13),
                              Text(
                                '${L.t('table')} ${t.label}',
                                style: const TextStyle(
                                  fontSize: 19,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: -0.3,
                                ),
                              ),
                              const SizedBox(height: 3),
                              if (t.occupied) ...[
                                Text(
                                  L.f('liveOrdersCount', {'n': live.length}),
                                  style: TextStyle(
                                    color: kGreyText,
                                    fontSize: 12.5,
                                  ),
                                ),
                                if (live.isNotEmpty)
                                  Text(
                                    '${L.f('pendingCount', {
                                          'n': pendingCount
                                        })}  •  '
                                    '${L.f('servedCount', {'n': servedCount})}',
                                    style: TextStyle(
                                      color: kGreyText,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                if (readyCount > 0)
                                  Text(
                                    L.f('readyCount', {'n': readyCount}),
                                    style: const TextStyle(
                                      color: Color(0xFF16A34A),
                                      fontWeight: FontWeight.w800,
                                      fontSize: 12.5,
                                    ),
                                  ),
                              ] else
                                Text(
                                  L.t('waitingQr'),
                                  style: TextStyle(
                                    color: kGreyText,
                                    fontSize: 12.5,
                                  ),
                                ),
                              const Spacer(),
                              if (t.occupied) ...[
                                AnimatedMoney(
                                  paise: t.runningTotalPaise,
                                  style: const TextStyle(
                                    fontSize: 20,
                                    fontWeight: FontWeight.w900,
                                  ),
                                ),
                                if (_collectable(t) &&
                                    [
                                      'waiter',
                                      'cashier',
                                      'admin',
                                    ].contains(Api.instance.staff?.role))
                                  Padding(
                                    padding: const EdgeInsets.only(top: 8),
                                    child: FilledButton.icon(
                                      style: FilledButton.styleFrom(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 14,
                                          vertical: 10,
                                        ),
                                      ),
                                      onPressed: () => Navigator.push(
                                        context,
                                        MaterialPageRoute<void>(
                                          builder: (_) =>
                                              TableDetailScreen(tableId: t.id),
                                        ),
                                      ).then((_) => _load(silent: true)),
                                      icon: const Icon(
                                        Icons.payments_rounded,
                                        size: 17,
                                      ),
                                      label: Text(L.t('collectPayment')),
                                    ),
                                  ),
                                if (t.bill != null)
                                  Text(
                                    t.bill!.isPaid
                                        ? L.t('billPaid')
                                        : L.t('billPending'),
                                    style: TextStyle(
                                      color: t.bill!.isPaid
                                          ? const Color(0xFF16A34A)
                                          : const Color(0xFFC2410C),
                                      fontSize: 12,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                              ] else
                                Icon(
                                  Icons.qr_code_2_rounded,
                                  color: kGreyText,
                                  size: 20,
                                ),
                            ],
                          ),
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class TableDetailScreen extends StatefulWidget {
  final String tableId;
  const TableDetailScreen({super.key, required this.tableId});
  @override
  State<TableDetailScreen> createState() => _TableDetailScreenState();
}

class _TableDetailScreenState extends State<TableDetailScreen> {
  DiningTable? _table;
  String? _error;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
    Api.instance.liveTick.addListener(_load);
  }

  @override
  void dispose() {
    Api.instance.liveTick.removeListener(_load);
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final tables = await Api.instance.tables();
      if (!mounted) return;
      setState(() {
        _table = tables.where((t) => t.id == widget.tableId).firstOrNull;
        _error = null;
      });
    } catch (e) {
      if (mounted) setState(() => _error = e.toString());
    }
  }

  Future<void> _makeBill() async {
    final sid = _table?.sessionId;
    if (sid == null) return;
    setState(() => _busy = true);
    try {
      await Api.instance.createBill(sid);
      await _load();
      if (mounted) showSnack(context, L.t('billMade'));
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pay(String method) async {
    final bill = _table?.bill;
    if (bill == null) return;
    final utrCtrl = TextEditingController(text: bill.paymentUtr ?? '');
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(L.f('payConfirmTitle', {'method': method.toUpperCase()})),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(
              L.f('payConfirmBody', {
                'amt': rupees(bill.totalPaise),
                'method': method.toUpperCase(),
              }),
            ),
            if (method == 'upi') ...[
              const SizedBox(height: 14),
              TextField(
                controller: utrCtrl,
                keyboardType: TextInputType.number,
                maxLength: 12,
                decoration: InputDecoration(hintText: L.t('utrHint')),
              ),
            ],
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(L.t('no')),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: Text(L.t('yesReceived')),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final tableLabel = _table?.label ?? '';
    final ordersSnapshot = _table?.orders ?? const <Order>[];
    setState(() => _busy = true);
    try {
      final paidBill = await Api.instance.payBill(
        bill.id,
        method,
        utr: method == 'upi' ? utrCtrl.text.trim() : null,
      );
      await _load();
      if (mounted) {
        await showSuccessBox(
          context,
          title: L.t('paymentDone'),
          subtitle: L.f('tableFreeAmt', {'amt': rupees(bill.totalPaise)}),
        );
      }
      if (mounted) {
        await Navigator.push(
          context,
          MaterialPageRoute<void>(
            builder: (_) => ReceiptScreen(
              bill: paidBill,
              tableLabel: tableLabel,
              orders: ordersSnapshot,
            ),
          ),
        );
      }
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _cancelOrder(Order o) async {
    final reason = await showCancelReasonSheet(context);
    if (reason == null) return;
    setState(() => _busy = true);
    try {
      await Api.instance.setOrderStatus(
        o.id,
        'cancelled',
        cancelReason: reason,
      );
      await _load();
      if (mounted) showSnack(context, L.t('cancelDone'));
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _sessionAction(Future<void> Function() run, String done) async {
    setState(() => _busy = true);
    try {
      await run();
      await _load();
      if (mounted) showSnack(context, done);
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _closeKick() async {
    final sid = _table?.sessionId;
    if (sid == null) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(L.t('closeKickTitle')),
        content: Text(L.t('closeKickBody')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(L.t('no')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
                backgroundColor: const Color(0xFFDC2626)),
            onPressed: () => Navigator.pop(context, true),
            child: Text(L.t('closeKick')),
          ),
        ],
      ),
    );
    if (ok != true) return;
    await _sessionAction(
      () => Api.instance.closeSession(sid),
      L.t('closeKickDone'),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = _table;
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
                      black: t == null
                          ? '${L.t('table')}, '
                          : '${L.t('table')} ${t.label}, ',
                      grey: t != null && t.occupied
                          ? L.t('tableLive')
                          : L.t('tableFree'),
                      size: 23,
                    ),
                  ),
                  CircleIconButton(
                    icon: Icons.refresh_rounded,
                    dark: true,
                    onTap: _load,
                  ),
                ],
              ),
            ),
            const OfflineBanner(),
            Expanded(
              child: t == null
                  ? (_error != null
                      ? ErrorState(message: _error!, onRetry: _load)
                      : const LoadingCards())
                  : RefreshIndicator(
                      color: kInk,
                      backgroundColor: kCard,
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
                        children: [
                          if (!t.occupied) ...[
                            Card(
                              child: Padding(
                                padding: const EdgeInsets.all(8),
                                child: EmptyState(
                                  icon: Icons.table_restaurant_rounded,
                                  title: L.t('tableFreeTitle'),
                                  subtitle: L.t('tableFreeSub'),
                                ),
                              ),
                            ),
                            if ([
                              'waiter',
                              'cashier',
                              'admin',
                            ].contains(Api.instance.staff?.role)) ...[
                              const SizedBox(height: 14),
                              FilledButton.icon(
                                onPressed: _busy
                                    ? null
                                    : () => _sessionAction(() async {
                                          await Api.instance.openSession(t.id);
                                        }, L.t('openTable')),
                                icon: const Icon(Icons.lock_open_rounded),
                                label: Text(L.t('openTable')),
                              ),
                            ],
                          ] else ...[
                            _antiMischiefCard(t),
                            const SizedBox(height: 18),
                            TwoToneHeadline(
                              black: L.t('ordersOfTable'),
                              grey: L.t('ofThisTable'),
                              size: 20,
                            ),
                            const SizedBox(height: 12),
                            ...t.orders
                                .where((o) => o.status != 'cancelled')
                                .toList()
                                .asMap()
                                .entries
                                .map(
                                  (e) => Padding(
                                    padding: const EdgeInsets.only(bottom: 10),
                                    child: FadeSlideIn(
                                      index: e.key,
                                      child: Card(
                                        child: Padding(
                                          padding: const EdgeInsets.all(15),
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              Row(
                                                children: [
                                                  Text(
                                                    '#${e.value.shortId}  •  ${timeAgo(e.value.createdAt)}',
                                                    style: TextStyle(
                                                      color: kGreyText,
                                                      fontSize: 12.5,
                                                    ),
                                                  ),
                                                  const Spacer(),
                                                  StatusChip(
                                                    status: e.value.status,
                                                  ),
                                                ],
                                              ),
                                              const SizedBox(height: 10),
                                              ...e.value.items.map(
                                                (i) => Padding(
                                                  padding:
                                                      const EdgeInsets.only(
                                                    bottom: 6,
                                                  ),
                                                  child: Row(
                                                    children: [
                                                      FoodVisual(
                                                        name: i.name,
                                                        category: '',
                                                        size: 34,
                                                      ),
                                                      const SizedBox(width: 9),
                                                      Expanded(
                                                        child: Text(
                                                          '${i.quantity}× ${i.name}${i.note != null && i.note!.isNotEmpty ? ' (${i.note})' : ''}',
                                                          style:
                                                              const TextStyle(
                                                            fontWeight:
                                                                FontWeight.w600,
                                                          ),
                                                        ),
                                                      ),
                                                      Text(
                                                        rupees(i.totalPaise),
                                                        style: const TextStyle(
                                                          fontWeight:
                                                              FontWeight.w800,
                                                        ),
                                                      ),
                                                    ],
                                                  ),
                                                ),
                                              ),
                                              if ([
                                                    'placed',
                                                    'accepted',
                                                  ].contains(e.value.status) &&
                                                  [
                                                    'waiter',
                                                    'cashier',
                                                    'admin',
                                                  ].contains(
                                                    Api.instance.staff?.role,
                                                  ))
                                                Align(
                                                  alignment:
                                                      Alignment.centerRight,
                                                  child: TextButton.icon(
                                                    onPressed: _busy
                                                        ? null
                                                        : () => _cancelOrder(
                                                              e.value,
                                                            ),
                                                    icon: const Icon(
                                                      Icons.cancel_outlined,
                                                      size: 17,
                                                      color: Color(0xFFDC2626),
                                                    ),
                                                    label: Text(
                                                      L.t('cancel'),
                                                      style: const TextStyle(
                                                        color: Color(
                                                          0xFFDC2626,
                                                        ),
                                                      ),
                                                    ),
                                                  ),
                                                ),
                                            ],
                                          ),
                                        ),
                                      ),
                                    ),
                                  ),
                                ),
                            const SizedBox(height: 8),
                            if (t.bill == null) ...[
                              Card(
                                child: Padding(
                                  padding: const EdgeInsets.all(17),
                                  child: Row(
                                    children: [
                                      Text(
                                        L.t('runningTotal'),
                                        style: const TextStyle(
                                          fontWeight: FontWeight.w700,
                                        ),
                                      ),
                                      const Spacer(),
                                      AnimatedMoney(
                                        paise: t.runningTotalPaise,
                                        style: const TextStyle(
                                          fontSize: 21,
                                          fontWeight: FontWeight.w900,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                              const SizedBox(height: 14),
                              if ([
                                'waiter',
                                'cashier',
                                'admin',
                              ].contains(Api.instance.staff?.role))
                                PressScale(
                                  child: FilledButton.icon(
                                    onPressed: _busy ? null : _makeBill,
                                    icon:
                                        const Icon(Icons.receipt_long_rounded),
                                    label: Text(L.t('makeBill')),
                                  ),
                                ),
                            ] else
                              _billCard(t.bill!),
                          ],
                        ],
                      ),
                    ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _antiMischiefCard(DiningTable t) {
    final s = t.session ?? const <String, dynamic>{};
    final pin = s['pin'] as String?;
    final devices = (s['deviceCount'] as num?)?.toInt() ?? 0;
    final pending = (s['pendingDeviceCount'] as num?)?.toInt() ?? 0;
    final canAct = [
      'waiter',
      'cashier',
      'admin',
    ].contains(Api.instance.staff?.role);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(17),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Icon(Icons.shield_outlined, color: kInk),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    '${L.f('devicesJoined', {'n': devices})}'
                    '${pending > 0 ? '  •  ${L.f('pendingDevices', {
                            'n': pending
                          })}' : ''}',
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                ),
                if (Api.instance.pinModeEnabled && pin != null)
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 7,
                    ),
                    decoration: BoxDecoration(
                      color: kAccent,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      '${L.t('tablePin')}: $pin',
                      style: TextStyle(
                        color: kOnAccent,
                        fontWeight: FontWeight.w900,
                        letterSpacing: 1,
                      ),
                    ),
                  ),
              ],
            ),
            if (canAct && t.sessionId != null) ...[
              const SizedBox(height: 13),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: [
                  FilledButton.icon(
                    onPressed: _busy
                        ? null
                        : () => _sessionAction(
                              () => Api.instance.allowDevice(t.sessionId!),
                              L.t('allowDeviceDone'),
                            ),
                    icon: const Icon(Icons.phone_android_rounded, size: 18),
                    label: Text(L.t('allowDevice')),
                  ),
                  if (Api.instance.pinModeEnabled)
                    OutlinedButton.icon(
                      onPressed: _busy
                          ? null
                          : () => _sessionAction(() async {
                                await Api.instance.regeneratePin(t.sessionId!);
                              }, L.t('regenPin')),
                      icon: const Icon(Icons.pin_rounded, size: 18),
                      label: Text(L.t('regenPin')),
                    ),
                  OutlinedButton.icon(
                    style: OutlinedButton.styleFrom(
                      foregroundColor: const Color(0xFFDC2626),
                    ),
                    onPressed: _busy ? null : _closeKick,
                    icon: const Icon(Icons.block_rounded, size: 18),
                    label: Text(L.t('closeKick')),
                  ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _billCard(Bill bill) {
    Widget row(String label, int paise, {bool bold = false}) => Padding(
          padding: const EdgeInsets.only(bottom: 7),
          child: Row(
            children: [
              Text(
                label,
                style: TextStyle(
                  fontWeight: bold ? FontWeight.w800 : FontWeight.w500,
                  fontSize: bold ? 17 : 14,
                  color: bold ? kInk : const Color(0xFF55524B),
                ),
              ),
              const Spacer(),
              Text(
                rupees(paise),
                style: TextStyle(
                  fontWeight: bold ? FontWeight.w900 : FontWeight.w700,
                  fontSize: bold ? 20 : 14,
                ),
              ),
            ],
          ),
        );
    return FadeSlideIn(
      child: Card(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(28),
          side: BorderSide(color: kCardBorder),
        ),
        child: Padding(
          padding: const EdgeInsets.all(19),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  Container(
                    width: 44,
                    height: 44,
                    decoration: BoxDecoration(
                      color: kAccent,
                      shape: BoxShape.circle,
                    ),
                    child: Icon(
                      Icons.receipt_long_rounded,
                      color: kOnAccent,
                      size: 21,
                    ),
                  ),
                  const SizedBox(width: 12),
                  Text(
                    L.t('gstBill'),
                    style: const TextStyle(
                        fontSize: 18, fontWeight: FontWeight.w800),
                  ),
                  const Spacer(),
                  StatusChip(status: bill.isPaid ? 'paid' : 'billed'),
                ],
              ),
              const Divider(height: 28),
              row(L.t('subtotal'), bill.subtotalPaise),
              if (bill.cgstPaise > 0) row('CGST', bill.cgstPaise),
              if (bill.sgstPaise > 0) row('SGST', bill.sgstPaise),
              const Divider(height: 24),
              row(L.t('total'), bill.totalPaise, bold: true),
              if (bill.isPaid)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    L.f('paidVia', {'method': bill.paymentMethod ?? ''}),
                    style: const TextStyle(
                      color: Color(0xFF16A34A),
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                )
              else if ([
                'waiter',
                'cashier',
                'admin',
              ].contains(Api.instance.staff?.role)) ...[
                const SizedBox(height: 14),
                if (bill.paymentClaimStatus == 'pending')
                  Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Text(
                      '${L.t('claimsTitle')}: ${rupees(bill.totalPaise)}'
                      '${bill.paymentUtr != null ? '  •  UTR ${bill.paymentUtr}' : ''}',
                      style: const TextStyle(
                        color: Color(0xFFB45309),
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                Wrap(
                  spacing: 10,
                  runSpacing: 10,
                  children: [
                    for (final (method, labelKey, icon) in [
                      ('upi', 'payUpi', Icons.qr_code_2_rounded),
                      ('cash', 'payCash', Icons.payments_rounded),
                      ('card', 'payCard', Icons.credit_card_rounded),
                    ])
                      if (Api.instance.paymentMethods[method] ?? false)
                        FilledButton.icon(
                          onPressed: _busy ? null : () => _pay(method),
                          icon: Icon(icon, size: 18),
                          label: Text(
                            '${L.t(labelKey)} — ${rupees(bill.totalPaise)}',
                          ),
                        ),
                  ],
                ),
              ],
              const SizedBox(height: 14),
              OutlinedButton.icon(
                onPressed: () => Navigator.push(
                  context,
                  MaterialPageRoute<void>(
                    builder: (_) => ReceiptScreen(
                      bill: bill,
                      tableLabel: _table?.label ?? '',
                      orders: _table?.orders ?? [],
                    ),
                  ),
                ),
                icon: const Icon(Icons.receipt_long_rounded),
                label: Text(L.t('receiptViewShare')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

/// Pending payment claims: confirm (pay by claimed method) or reject
/// with reason (not_received / wrong_amount), same as web.
class ClaimsCard extends StatefulWidget {
  final List<PaymentClaim> claims;
  final VoidCallback onDone;
  const ClaimsCard({super.key, required this.claims, required this.onDone});
  @override
  State<ClaimsCard> createState() => _ClaimsCardState();
}

class _ClaimsCardState extends State<ClaimsCard> {
  final Set<String> _busy = {};

  Future<void> _confirm(PaymentClaim c) async {
    setState(() => _busy.add(c.billId));
    try {
      await Api.instance.payBill(c.billId, c.method, utr: c.utr);
      if (mounted) showSnack(context, L.t('claimConfirmed'));
      widget.onDone();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy.remove(c.billId));
    }
  }

  Future<void> _reject(PaymentClaim c) async {
    final reason = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(L.t('rejectTitle')),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            OutlinedButton(
              onPressed: () => Navigator.pop(context, 'not_received'),
              child: Text(L.t('rejectNotReceived')),
            ),
            const SizedBox(height: 10),
            OutlinedButton(
              onPressed: () => Navigator.pop(context, 'wrong_amount'),
              child: Text(L.t('rejectWrongAmount')),
            ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: Text(L.t('back')),
          ),
        ],
      ),
    );
    if (reason == null) return;
    setState(() => _busy.add(c.billId));
    try {
      await Api.instance.rejectClaim(c.billId, reason);
      if (mounted) showSnack(context, L.t('claimRejected'));
      widget.onDone();
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy.remove(c.billId));
    }
  }

  @override
  Widget build(BuildContext context) => Card(
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(24),
          side: const BorderSide(color: Color(0xFFF3D9A4), width: 1.4),
        ),
        child: Padding(
          padding: const EdgeInsets.all(17),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  const Icon(Icons.verified_outlined, color: Color(0xFFB45309)),
                  const SizedBox(width: 10),
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          L.t('claimsTitle'),
                          style: const TextStyle(fontWeight: FontWeight.w900),
                        ),
                        Text(
                          L.t('claimsSub'),
                          style: TextStyle(color: kGreyText, fontSize: 12),
                        ),
                      ],
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              for (final c in widget.claims)
                Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${L.t('table')} ${c.tableLabel}  •  ${rupees(c.amountPaise)}  •  ${c.method.toUpperCase()}',
                              style:
                                  const TextStyle(fontWeight: FontWeight.w800),
                            ),
                            Text(
                              [
                                if (c.utr != null) 'UTR ${c.utr}',
                                if (c.claimedAt != null)
                                  L.f('claimedAt',
                                      {'when': timeAgo(c.claimedAt!)}),
                              ].join('  •  '),
                              style: TextStyle(
                                color: kGreyText,
                                fontSize: 12,
                              ),
                            ),
                          ],
                        ),
                      ),
                      TextButton(
                        onPressed:
                            _busy.contains(c.billId) ? null : () => _reject(c),
                        child: Text(
                          L.t('claimReject'),
                          style: const TextStyle(color: Color(0xFFDC2626)),
                        ),
                      ),
                      FilledButton(
                        onPressed:
                            _busy.contains(c.billId) ? null : () => _confirm(c),
                        child: Text(L.t('claimConfirm')),
                      ),
                    ],
                  ),
                ),
            ],
          ),
        ),
      );
}
