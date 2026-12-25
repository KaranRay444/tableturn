import 'dart:async';

import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';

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
            labelText: 'Table label (jaise T9)',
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
      if (mounted)
        showSnack(
          context,
          'Table $label add ho gayi, QR tab me QR mil jayega.',
        );
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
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
      floatingActionButton: (Api.instance.staff?.isAdmin ?? false)
          ? FloatingActionButton.extended(
              onPressed: _addTable,
              backgroundColor: kOrange,
              foregroundColor: Colors.white,
              icon: const Icon(Icons.add),
              label: const Text('Table'),
            )
          : null,
      body: RefreshIndicator(
        color: kOrange,
        onRefresh: _load,
        child: GridView.builder(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
          gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: 14,
            crossAxisSpacing: 14,
            childAspectRatio: 0.92,
          ),
          itemCount: _tables.length,
          itemBuilder: (_, i) {
            final t = _tables[i];
            final live = t.liveOrders;
            final readyCount = live.where((o) => o.status == 'ready').length;
            return Card(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(18),
                side: t.occupied
                    ? const BorderSide(color: kOrange, width: 1.6)
                    : BorderSide.none,
              ),
              child: InkWell(
                borderRadius: BorderRadius.circular(18),
                onTap: () async {
                  await Navigator.push(
                    context,
                    MaterialPageRoute(
                      builder: (_) => TableDetailScreen(tableId: t.id),
                    ),
                  );
                  _load(silent: true);
                },
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            t.label,
                            style: const TextStyle(
                              fontSize: 26,
                              fontWeight: FontWeight.w900,
                            ),
                          ),
                          const Spacer(),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 9,
                              vertical: 4,
                            ),
                            decoration: BoxDecoration(
                              color:
                                  (t.occupied
                                          ? kOrange
                                          : const Color(0xFF16A34A))
                                      .withValues(alpha: 0.12),
                              borderRadius: BorderRadius.circular(20),
                            ),
                            child: Text(
                              t.occupied ? 'Occupied' : 'Free',
                              style: TextStyle(
                                color: t.occupied
                                    ? kOrange
                                    : const Color(0xFF16A34A),
                                fontWeight: FontWeight.w800,
                                fontSize: 12,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const Spacer(),
                      if (t.occupied) ...[
                        Text(
                          '${live.length} live order${live.length == 1 ? '' : 's'}',
                          style: TextStyle(
                            color: Colors.grey.shade700,
                            fontSize: 13,
                          ),
                        ),
                        if (readyCount > 0)
                          Text(
                            '$readyCount ready to serve',
                            style: const TextStyle(
                              color: Color(0xFF16A34A),
                              fontWeight: FontWeight.w700,
                              fontSize: 13,
                            ),
                          ),
                        const SizedBox(height: 4),
                        Text(
                          rupees(t.runningTotalPaise),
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
                                  ? Colors.green
                                  : Colors.deepOrange,
                              fontSize: 12,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                      ] else
                        Text(
                          'QR scan ka wait kar raha hai',
                          style: TextStyle(
                            color: Colors.grey.shade600,
                            fontSize: 13,
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            );
          },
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
    setState(() => _busy = true);
    try {
      await Api.instance.payCash(bill.id);
      await _load();
      if (mounted) showSnack(context, 'Payment ho gaya. Table free hai.');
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
      appBar: AppBar(title: Text(t == null ? 'Table' : 'Table ${t.label}')),
      body: Column(
        children: [
          const OfflineBanner(),
          Expanded(
            child: t == null
                ? (_error != null
                      ? ErrorState(message: _error!, onRetry: _load)
                      : const Center(
                          child: CircularProgressIndicator(color: kOrange),
                        ))
                : RefreshIndicator(
                    color: kOrange,
                    onRefresh: _load,
                    child: ListView(
                      padding: const EdgeInsets.all(16),
                      children: [
                        if (!t.occupied)
                          const Card(
                            child: Padding(
                              padding: EdgeInsets.all(8),
                              child: EmptyState(
                                icon: Icons.table_restaurant,
                                title: 'Table free hai',
                                subtitle: 'Guest table ka QR scan karke order karega to session yahan khul jayega.',
                              ),
                            ),
                          )
                        else ...[
                          const Text(
                            'Orders',
                            style: TextStyle(
                              fontSize: 18,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                          const SizedBox(height: 10),
                          ...t.orders
                              .where((o) => o.status != 'cancelled')
                              .map(
                                (o) => Padding(
                                  padding: const EdgeInsets.only(bottom: 10),
                                  child: Card(
                                    child: Padding(
                                      padding: const EdgeInsets.all(14),
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Row(
                                            children: [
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
                                          const SizedBox(height: 8),
                                          ...o.items.map(
                                            (i) => Padding(
                                              padding: const EdgeInsets.only(
                                                bottom: 4,
                                              ),
                                              child: Row(
                                                children: [
                                                  Expanded(
                                                    child: Text(
                                                      '${i.quantity}× ${i.name}${i.note != null && i.note!.isNotEmpty ? ' (${i.note})' : ''}',
                                                    ),
                                                  ),
                                                  Text(rupees(i.totalPaise)),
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
                          const SizedBox(height: 8),
                          if (t.bill == null) ...[
                            Card(
                              child: Padding(
                                padding: const EdgeInsets.all(16),
                                child: Row(
                                  children: [
                                    const Text(
                                      'Running total',
                                      style: TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    const Spacer(),
                                    Text(
                                      rupees(t.runningTotalPaise),
                                      style: const TextStyle(
                                        fontSize: 20,
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                            const SizedBox(height: 14),
                            if (Api.instance.staff?.canBill ?? false)
                              FilledButton.icon(
                                onPressed: _busy ? null : _makeBill,
                                icon: const Icon(Icons.receipt_long),
                                label: const Text(
                                  'GST bill banao (sab served hone par)',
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
    );
  }

  Widget _billCard(Bill bill) {
    Widget row(String label, int paise, {bool bold = false}) => Padding(
      padding: const EdgeInsets.only(bottom: 6),
      child: Row(
        children: [
          Text(
            label,
            style: TextStyle(
              fontWeight: bold ? FontWeight.w800 : FontWeight.w500,
              fontSize: bold ? 17 : 14,
            ),
          ),
          const Spacer(),
          Text(
            rupees(paise),
            style: TextStyle(
              fontWeight: bold ? FontWeight.w900 : FontWeight.w600,
              fontSize: bold ? 19 : 14,
            ),
          ),
        ],
      ),
    );
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                const Icon(Icons.receipt_long, color: kOrange),
                const SizedBox(width: 10),
                const Text(
                  'GST Bill',
                  style: TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
                ),
                const Spacer(),
                StatusChip(status: bill.isPaid ? 'paid' : 'billed'),
              ],
            ),
            const Divider(height: 26),
            row('Subtotal', bill.subtotalPaise),
            row('CGST (2.5%)', bill.cgstPaise),
            row('SGST (2.5%)', bill.sgstPaise),
            const Divider(height: 22),
            row('Total', bill.totalPaise, bold: true),
            if (bill.isPaid)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Text(
                  'Paid via ${bill.paymentMethod ?? ''}',
                  style: const TextStyle(
                    color: Colors.green,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              )
            else if (Api.instance.staff?.canBill ?? false) ...[
              const SizedBox(height: 12),
              FilledButton.icon(
                onPressed: _busy ? null : _payCash,
                icon: const Icon(Icons.payments),
                label: Text(
                  'Cash mila — ${rupees(bill.totalPaise)} paid mark karo',
                ),
              ),
              const SizedBox(height: 8),
              Text(
                'Online payment guest apne phone se QR page par kar sakta hai (Razorpay configured ho to).',
                style: TextStyle(color: Colors.grey.shade600, fontSize: 12),
                textAlign: TextAlign.center,
              ),
            ],
          ],
        ),
      ),
    );
  }
}
