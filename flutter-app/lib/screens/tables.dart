import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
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
      if (!mounted) return;
      setState(() {
        _tables = tables;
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

  Future<void> _addTable() async {
    final ctrl = TextEditingController();
    final label = await showDialog<String>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Nayi table add karo'),
        content: TextField(
          controller: ctrl,
          autofocus: true,
          decoration: const InputDecoration(
            hintText: 'Table label (jaise T9)',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, ctrl.text.trim()),
            child: const Text('Add'),
          ),
        ],
      ),
    );
    if (label == null || label.isEmpty) return;
    try {
      await Api.instance.createTable(label);
      await _load();
      if (mounted) {
        showSnack(
          context,
          'Table $label add ho gayi, QR tab me QR mil jayega.',
        );
      }
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    }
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
        backgroundColor: Colors.white,
        onRefresh: _load,
        child: CustomScrollView(
          slivers: [
            SliverPadding(
              padding: const EdgeInsets.fromLTRB(18, 14, 18, 0),
              sliver: SliverList.list(
                children: [
                  FadeSlideIn(
                    child: GreetingHeader(
                      title: 'Tables',
                      subtitle:
                          '$occupied occupied  •  ${_tables.length - occupied} free',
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
                  const FadeSlideIn(
                    index: 1,
                    child: TwoToneHeadline(
                      black: 'Pick a table, ',
                      grey: 'live status',
                    ),
                  ),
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
                  childAspectRatio: 0.78,
                ),
                itemCount: _tables.length,
                itemBuilder: (_, i) {
                  final t = _tables[i];
                  final live = t.liveOrders;
                  final readyCount = live
                      .where((o) => o.status == 'ready')
                      .length;
                  final statusColorT = t.occupied
                      ? kOrange
                      : const Color(0xFF16A34A);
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
                              : const BorderSide(color: kCardBorder),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(15),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Row(
                                children: [
                                  AnimatedContainer(
                                    duration: const Duration(
                                      milliseconds: 350,
                                    ),
                                    curve: Curves.easeOutCubic,
                                    width: 52,
                                    height: 52,
                                    decoration: BoxDecoration(
                                      color: t.occupied
                                          ? kInk
                                          : kCream,
                                      shape: BoxShape.circle,
                                    ),
                                    child: Icon(
                                      Icons.table_restaurant_rounded,
                                      color: t.occupied
                                          ? Colors.white
                                          : kInk,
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
                                          t.occupied ? 'Occupied' : 'Free',
                                          style: TextStyle(
                                            color: statusColorT,
                                            fontWeight: FontWeight.w800,
                                            fontSize: 11.5,
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ),
                              const SizedBox(height: 13),
                              Text(
                                'Table ${t.label}',
                                style: const TextStyle(
                                  fontSize: 19,
                                  fontWeight: FontWeight.w900,
                                  letterSpacing: -0.3,
                                ),
                              ),
                              const SizedBox(height: 3),
                              if (t.occupied) ...[
                                Text(
                                  '${live.length} live order${live.length == 1 ? '' : 's'}',
                                  style: const TextStyle(
                                    color: kGreyText,
                                    fontSize: 12.5,
                                  ),
                                ),
                                if (readyCount > 0)
                                  Text(
                                    '$readyCount ready to serve',
                                    style: const TextStyle(
                                      color: Color(0xFF16A34A),
                                      fontWeight: FontWeight.w800,
                                      fontSize: 12.5,
                                    ),
                                  ),
                              ] else
                                const Text(
                                  'QR scan ka wait kar raha hai',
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
                                if (t.bill != null)
                                  Text(
                                    t.bill!.isPaid
                                        ? 'Bill paid'
                                        : 'Bill bana hai — payment baki',
                                    style: TextStyle(
                                      color: t.bill!.isPaid
                                          ? const Color(0xFF16A34A)
                                          : const Color(0xFFC2410C),
                                      fontSize: 11.5,
                                      fontWeight: FontWeight.w800,
                                    ),
                                  ),
                              ] else
                                const Icon(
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
      if (mounted) showSnack(context, 'Bill ban gaya.');
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _payCash() async {
    final bill = _table?.bill;
    if (bill == null) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text('Cash payment confirm?'),
        content: Text(
          '${rupees(bill.totalPaise)} cash mil gaya? Bill paid mark ho jayega aur table free ho jayegi.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: const Text('Nahi'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(context, true),
            child: const Text('Ha, mil gaya'),
          ),
        ],
      ),
    );
    if (ok != true) return;
    final tableLabel = _table?.label ?? '';
    final ordersSnapshot = _table?.orders ?? const <Order>[];
    setState(() => _busy = true);
    try {
      final paidBill = await Api.instance.payCash(bill.id);
      await _load();
      if (mounted) {
        await showSuccessBox(
          context,
          title: 'Payment ho gaya',
          subtitle: 'Table free hai  •  ${rupees(bill.totalPaise)}',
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
                      black: t == null ? 'Table, ' : 'Table ${t.label}, ',
                      grey: t != null && t.occupied ? 'live hai' : 'free hai',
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
                      backgroundColor: Colors.white,
                      onRefresh: _load,
                      child: ListView(
                        padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
                        children: [
                          if (!t.occupied)
                            const Card(
                              child: Padding(
                                padding: EdgeInsets.all(8),
                                child: EmptyState(
                                  icon: Icons.table_restaurant_rounded,
                                  title: 'Table free hai',
                                  subtitle:
                                      'Guest table ka QR scan karke order karega to session yahan khul jayega.',
                                ),
                              ),
                            )
                          else ...[
                            const TwoToneHeadline(
                              black: 'Orders, ',
                              grey: 'is table ke',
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
                                                    style: const TextStyle(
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
                                                                    FontWeight
                                                                        .w600,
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
                                      const Text(
                                        'Running total',
                                        style: TextStyle(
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
                              if (Api.instance.staff?.canBill ?? false)
                                PressScale(
                                  child: FilledButton.icon(
                                    onPressed: _busy ? null : _makeBill,
                                    icon: const Icon(
                                      Icons.receipt_long_rounded,
                                    ),
                                    label: const Text(
                                      'GST bill banao (sab served hone par)',
                                    ),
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
          side: const BorderSide(color: kCardBorder),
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
                    decoration: const BoxDecoration(
                      color: kInk,
                      shape: BoxShape.circle,
                    ),
                    child: const Icon(
                      Icons.receipt_long_rounded,
                      color: Colors.white,
                      size: 21,
                    ),
                  ),
                  const SizedBox(width: 12),
                  const Text(
                    'GST Bill',
                    style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                  ),
                  const Spacer(),
                  StatusChip(status: bill.isPaid ? 'paid' : 'billed'),
                ],
              ),
              const Divider(height: 28),
              row('Subtotal', bill.subtotalPaise),
              if (bill.cgstPaise > 0) row('CGST', bill.cgstPaise),
              if (bill.sgstPaise > 0) row('SGST', bill.sgstPaise),
              const Divider(height: 24),
              row('Total', bill.totalPaise, bold: true),
              if (bill.isPaid)
                Padding(
                  padding: const EdgeInsets.only(top: 8),
                  child: Text(
                    'Paid via ${bill.paymentMethod ?? ''}',
                    style: const TextStyle(
                      color: Color(0xFF16A34A),
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                )
              else if (Api.instance.staff?.canBill ?? false) ...[
                const SizedBox(height: 14),
                PressScale(
                  child: FilledButton.icon(
                    onPressed: _busy ? null : _payCash,
                    icon: const Icon(Icons.payments_rounded),
                    label: Text(
                      'Cash mila — ${rupees(bill.totalPaise)} paid mark karo',
                    ),
                  ),
                ),
                const SizedBox(height: 9),
                const Text(
                  'Online payment guest apne phone se QR page par kar sakta hai (Razorpay configured ho to).',
                  style: TextStyle(color: kGreyText, fontSize: 12),
                  textAlign: TextAlign.center,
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
                      orders: _table?.orders ?? const [],
                    ),
                  ),
                ),
                icon: const Icon(Icons.receipt_long_rounded),
                label: const Text('Receipt dekho / Share karo'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
