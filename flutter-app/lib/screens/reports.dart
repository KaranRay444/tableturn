import 'dart:convert';
import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:share_plus/share_plus.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';

/// Sales reports with date range + CSV share (admin/cashier, v1.3.0).
/// Data: GET /staff/reports/sales (max 62 days, server-enforced).
class ReportsScreen extends StatefulWidget {
  const ReportsScreen({super.key});
  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  String _preset = '7';
  String _from = istDateDaysAgo(6);
  String _to = istDateDaysAgo(0);
  SalesReport? _report;
  String? _error;
  bool _loading = true;
  bool _sharing = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final r = await Api.instance.salesReport(_from, _to);
      if (mounted) {
        setState(() {
          _report = r;
          _loading = false;
        });
      }
    } catch (e) {
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
    }
  }

  void _setPreset(String p) {
    setState(() {
      _preset = p;
      _to = istDateDaysAgo(0);
      _from = switch (p) {
        'today' => _to,
        '30' => istDateDaysAgo(29),
        _ => istDateDaysAgo(6),
      };
    });
    _load();
  }

  Future<void> _pickCustom() async {
    final now = DateTime.now();
    final range = await showDateRangePicker(
      context: context,
      firstDate: DateTime(now.year - 1),
      lastDate: now,
      initialDateRange: DateTimeRange(
        start: DateTime.tryParse(_from) ?? now,
        end: DateTime.tryParse(_to) ?? now,
      ),
    );
    if (range == null) return;
    String fmt(DateTime d) =>
        '${d.year}-${d.month.toString().padLeft(2, '0')}-${d.day.toString().padLeft(2, '0')}';
    setState(() {
      _preset = 'custom';
      _from = fmt(range.start);
      _to = fmt(range.end);
    });
    _load();
  }

  Future<void> _shareCsv() async {
    final r = _report;
    if (r == null) return;
    setState(() => _sharing = true);
    try {
      // BOM so Excel reads ₹/Hindi names correctly.
      final csv = '\uFEFF${salesCsv(r, Api.instance.restaurantName)}';
      await SharePlus.instance.share(
        ShareParams(
          files: [
            XFile.fromData(
              utf8.encode(csv),
              name: 'tableturn-sales-${r.from}-to-${r.to}.csv',
              mimeType: 'text/csv',
            ),
          ],
          subject: '${Api.instance.restaurantName} sales ${r.from} to ${r.to}',
        ),
      );
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _sharing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final r = _report;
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
                      black: '${L.t('reports')}, ',
                      grey: L.t('salesWord'),
                      size: 23,
                    ),
                  ),
                ],
              ),
            ),
            Expanded(
              child: RefreshIndicator(
                color: kAccent,
                backgroundColor: kCard,
                onRefresh: _load,
                child: ListView(
                  padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
                  children: [
                    Row(
                      children: [
                        for (final (key, label) in [
                          ('today', L.t('rangeToday')),
                          ('7', L.t('range7')),
                          ('30', L.t('range30')),
                          ('custom', L.t('rangeCustom')),
                        ]) ...[
                          Expanded(
                            child: PressScale(
                              onTap: () => key == 'custom'
                                  ? _pickCustom()
                                  : _setPreset(key),
                              child: AnimatedContainer(
                                duration: const Duration(milliseconds: 260),
                                padding: const EdgeInsets.symmetric(
                                  vertical: 12,
                                ),
                                decoration: BoxDecoration(
                                  color: _preset == key ? kAccent : kSoft,
                                  borderRadius: BorderRadius.circular(999),
                                ),
                                child: Text(
                                  label,
                                  textAlign: TextAlign.center,
                                  style: TextStyle(
                                    color: _preset == key ? kOnAccent : kInk,
                                    fontWeight: FontWeight.w800,
                                    fontSize: 13,
                                  ),
                                ),
                              ),
                            ),
                          ),
                          if (key != 'custom') const SizedBox(width: 8),
                        ],
                      ],
                    ),
                    const SizedBox(height: 10),
                    Text(
                      '$_from  →  $_to',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: kGreyText,
                        fontWeight: FontWeight.w700,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 16),
                    if (_loading)
                      const Padding(
                        padding: EdgeInsets.only(top: 60),
                        child: Center(child: CircularProgressIndicator()),
                      )
                    else if (_error != null)
                      ErrorState(message: _error!, onRetry: _load)
                    else if (r != null) ...[
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                L.t('totalSale'),
                                style: TextStyle(
                                  color: kGreyText,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                              const SizedBox(height: 6),
                              AnimatedMoney(
                                paise: r.revenuePaise,
                                style: const TextStyle(
                                  fontSize: 36,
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
                                    L.f('billsPaid', {'n': r.billsPaid}),
                                  ),
                                  _pill(
                                    Icons.shopping_bag_outlined,
                                    '${r.ordersPlaced} ${L.t('ordersWord')}',
                                  ),
                                  _pill(
                                    Icons.payments_outlined,
                                    L.f('cashAmt', {
                                      'amt': rupees(r.cashPaise),
                                    }),
                                  ),
                                  _pill(
                                    Icons.qr_code_2_rounded,
                                    'UPI ${rupees(r.upiPaise)}',
                                  ),
                                  _pill(
                                    Icons.credit_card_rounded,
                                    'Card ${rupees(r.cardPaise)}',
                                  ),
                                  _pill(
                                    Icons.account_balance_outlined,
                                    '${L.t('gstWord')} ${rupees(r.gstPaise)}',
                                  ),
                                  if (r.cancelledCount > 0)
                                    _pill(
                                      Icons.cancel_outlined,
                                      '${L.t('cancelledWord')}: ${r.cancelledCount}',
                                    ),
                                ],
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: 14),
                      PressScale(
                        child: FilledButton.icon(
                          onPressed: _sharing ? null : _shareCsv,
                          icon: const Icon(Icons.ios_share_rounded),
                          label: Text(L.t('shareCsv')),
                        ),
                      ),
                      const SizedBox(height: 22),
                      TwoToneHeadline(
                        black: '${L.t('dailySale')}, ',
                        grey: L.t('salesWord'),
                        size: 19,
                      ),
                      const SizedBox(height: 12),
                      if (r.daily.every((d) => d.revenuePaise == 0))
                        Card(
                          child: Padding(
                            padding: const EdgeInsets.all(22),
                            child: Text(
                              L.t('noSaleRange'),
                              textAlign: TextAlign.center,
                              style: TextStyle(color: kGreyText),
                            ),
                          ),
                        )
                      else
                        Card(
                          child: Column(
                            children: [
                              for (final d in r.daily.reversed)
                                Padding(
                                  padding: const EdgeInsets.fromLTRB(
                                    16,
                                    11,
                                    16,
                                    11,
                                  ),
                                  child: Row(
                                    children: [
                                      SizedBox(
                                        width: 86,
                                        child: Text(
                                          d.date.substring(5),
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w800,
                                            fontSize: 13,
                                          ),
                                        ),
                                      ),
                                      Expanded(
                                        child: ClipRRect(
                                          borderRadius:
                                              BorderRadius.circular(99),
                                          child: LinearProgressIndicator(
                                            value: _barFraction(r, d),
                                            minHeight: 9,
                                            backgroundColor: kSoft,
                                            color: kAccent,
                                          ),
                                        ),
                                      ),
                                      const SizedBox(width: 12),
                                      Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.end,
                                        children: [
                                          Text(
                                            rupees(d.revenuePaise),
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w900,
                                              fontSize: 13.5,
                                            ),
                                          ),
                                          Text(
                                            L.f('billsPaid', {
                                              'n': d.billsPaid,
                                            }),
                                            style: TextStyle(
                                              color: kGreyText,
                                              fontSize: 11,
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
                      if (r.topItems.isNotEmpty) ...[
                        const SizedBox(height: 22),
                        TwoToneHeadline(
                          black: L.t('topItems'),
                          grey: L.t('bestSellers'),
                          size: 19,
                        ),
                        const SizedBox(height: 12),
                        Card(
                          child: Column(
                            children: r.topItems.map((i) {
                              final name = i['name'] as String? ?? '';
                              return Padding(
                                padding: const EdgeInsets.fromLTRB(
                                  14,
                                  10,
                                  16,
                                  10,
                                ),
                                child: Row(
                                  children: [
                                    FoodVisual(
                                      name: name,
                                      category: '',
                                      size: 46,
                                    ),
                                    const SizedBox(width: 12),
                                    Expanded(
                                      child: Column(
                                        crossAxisAlignment:
                                            CrossAxisAlignment.start,
                                        children: [
                                          Text(
                                            name,
                                            style: const TextStyle(
                                              fontWeight: FontWeight.w700,
                                            ),
                                          ),
                                          Text(
                                            L.f('sold', {'n': i['quantity']}),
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
                                        ((i['revenuePaise'] as num?) ?? 0)
                                            .toInt(),
                                      ),
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w900,
                                      ),
                                    ),
                                  ],
                                ),
                              );
                            }).toList(),
                          ),
                        ),
                      ],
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

  double _barFraction(
    SalesReport r,
    ({String date, int revenuePaise, int billsPaid, int ordersPlaced}) d,
  ) {
    final maxRev = r.daily.fold(0, (m, x) => math.max(m, x.revenuePaise));
    if (maxRev == 0) return 0;
    return (d.revenuePaise / maxRev).clamp(0.02, 1);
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
}
