import 'dart:convert';

import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../platform.dart';
import '../prefs.dart';
import '../sounds.dart';
import '../theme.dart';
import '../widgets/common.dart';
import 'info.dart';
import 'reports.dart';

class SettingsScreen extends StatefulWidget {
  final VoidCallback onLoggedOut;
  const SettingsScreen({super.key, required this.onLoggedOut});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final _url = TextEditingController(text: Api.instance.baseUrl);
  late final _note = TextEditingController(
    text: Api.instance.openingHoursNote ?? '',
  );
  final _upiId = TextEditingController();
  final _footer = TextEditingController();
  final _gstin = TextEditingController();
  final _restName = TextEditingController();
  final _gstRate = TextEditingController();
  final _printHeader = TextEditingController();
  final _maxPrints = TextEditingController();
  final _copies = TextEditingController();
  final _maxQtyItem = TextEditingController();
  final _maxQtyOrder = TextEditingController();

  PaymentSettings? _pay;
  Map<String, dynamic>? _printing;
  bool _savingPay = false;
  bool _savingBrand = false;
  bool _savingPrint = false;

  bool get _isAdmin => Api.instance.staff?.isAdmin ?? false;

  @override
  void initState() {
    super.initState();
    _refresh();
    Api.instance.liveTick.addListener(_refresh);
  }

  @override
  void dispose() {
    Api.instance.liveTick.removeListener(_refresh);
    super.dispose();
  }

  Future<void> _refresh() async {
    try {
      await Api.instance.tables();
      await Api.instance.fetchSubscription();
    } catch (_) {}
    await Api.instance.fetchBranding();
    _printing = Api.instance.printing ?? await Api.instance.fetchPrinting();
    if (_isAdmin) {
      try {
        _pay = await Api.instance.fetchPaymentSettings();
        _upiId.text = _pay?.upiId ?? '';
      } catch (_) {}
      try {
        final r = await Api.instance.fetchRestaurantSettings();
        _restName.text = r.name;
        _gstRate.text = (r.gstRateBps / 100).toStringAsFixed(
          r.gstRateBps % 100 == 0 ? 0 : 2,
        );
      } catch (_) {}
    }
    _footer.text = Api.instance.branding.receiptFooter ?? '';
    _gstin.text = Api.instance.branding.gstin ?? '';
    final p = _printing;
    if (p != null) {
      _printHeader.text = p['receiptHeader'] as String? ?? '';
      _maxPrints.text = '${p['maxBillPrints'] ?? 3}';
      _copies.text = '${p['printCopies'] ?? 1}';
      _maxQtyItem.text = '${p['maxQtyPerItem'] ?? 20}';
      _maxQtyOrder.text = '${p['maxQtyPerOrder'] ?? 60}';
    }
    if (mounted) setState(() {});
  }

  Future<void> _saveUrl() async {
    var url = _url.text.trim();
    if (!url.startsWith('http')) url = 'https://$url';
    await Api.instance.setBaseUrl(url);
    Api.instance.connectSocket();
    if (mounted) {
      showSnack(context, L.f('serverSaved', {'url': Api.instance.baseUrl}));
    }
  }

  Future<void> _savePayment() async {
    final pay = _pay;
    if (pay == null) return;
    setState(() => _savingPay = true);
    try {
      _pay = await Api.instance.savePaymentSettings(
        upiId: _upiId.text.trim(),
        acceptUpi: pay.acceptUpi,
        acceptCash: pay.acceptCash,
        acceptCard: pay.acceptCard,
      );
      await Api.instance.tables();
      if (mounted) showSnack(context, L.t('upiSaved'));
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingPay = false);
    }
  }

  Future<void> _saveBranding({String? logoUrl, bool clearLogo = false}) async {
    setState(() => _savingBrand = true);
    try {
      await Api.instance.saveBranding(
        logoUrl: logoUrl,
        clearLogo: clearLogo,
        receiptFooter: _footer.text.trim(),
        gstin: _gstin.text.trim(),
      );
      if (mounted) showSnack(context, L.t('brandingSaved'));
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingBrand = false);
    }
  }

  Future<void> _pickLogo() async {
    try {
      final dataUrl = await Platform.pickImageDataUrl();
      if (dataUrl == null) return;
      await _saveBranding(logoUrl: dataUrl);
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    }
  }

  Future<void> _savePrinting() async {
    final p = _printing;
    if (p == null) return;
    setState(() => _savingPrint = true);
    try {
      _printing = await Api.instance.savePrinting({
        'printPaperSize': p['printPaperSize'],
        'printCopies': int.tryParse(_copies.text.trim()) ?? 1,
        'maxBillPrints': int.tryParse(_maxPrints.text.trim()) ?? 3,
        'receiptHeader': _printHeader.text.trim(),
        'printShowLogo': p['printShowLogo'] == true,
        'printShowGstin': p['printShowGstin'] == true,
        'printShowTableOrder': p['printShowTableOrder'] == true,
        'printDuplicateWatermark': p['printDuplicateWatermark'] == true,
        'printAutoBill': p['printAutoBill'] == true,
        'printAutoKot': p['printAutoKot'] == true,
        'maxQtyPerItem': int.tryParse(_maxQtyItem.text.trim()) ?? 20,
        'maxQtyPerOrder': int.tryParse(_maxQtyOrder.text.trim()) ?? 60,
      });
      if (mounted) showSnack(context, L.t('printingSaved'));
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    } finally {
      if (mounted) setState(() => _savingPrint = false);
    }
  }

  Future<void> _confirmLogout() async {
    final ok = await showDialog<bool>(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(L.t('logoutTitle')),
        content: Text(L.t('logoutBody')),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(context, false),
            child: Text(L.t('cancel')),
          ),
          FilledButton(
            style: FilledButton.styleFrom(
              backgroundColor: const Color(0xFFDC2626),
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.pop(context, true),
            child: Text(L.t('logout')),
          ),
        ],
      ),
    );
    if (ok == true) {
      await Api.instance.logout();
      widget.onLoggedOut();
    }
  }

  @override
  Widget build(BuildContext context) {
    final staff = Api.instance.staff;
    final prefs = AppPrefs.instance;
    return ListenableBuilder(
      listenable: prefs.tick,
      builder: (_, __) => ListView(
        padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
        children: [
          FadeSlideIn(
            child: GreetingHeader(
              title: L.t('settings'),
              subtitle: L.t('settingsSub'),
            ),
          ),
          const SizedBox(height: 20),
          FadeSlideIn(
            index: 1,
            child: TwoToneHeadline(
              black: L.t('yourPlace'),
              grey: L.t('yourRules'),
            ),
          ),
          const SizedBox(height: 18),
          // Profile
          FadeSlideIn(
            index: 2,
            child: Card(
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(28),
                side: BorderSide(color: kCardBorder),
              ),
              child: Padding(
                padding: const EdgeInsets.all(19),
                child: Row(
                  children: [
                    const LogoMark(size: 58),
                    const SizedBox(width: 16),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            Api.instance.restaurantName,
                            style: const TextStyle(
                              fontSize: 19,
                              fontWeight: FontWeight.w900,
                              letterSpacing: -0.3,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            staff?.email ?? '',
                            style: TextStyle(color: kGreyText),
                          ),
                          const SizedBox(height: 9),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 11,
                              vertical: 5,
                            ),
                            decoration: BoxDecoration(
                              color: kAccent,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              (staff?.role ?? '').toUpperCase(),
                              style: TextStyle(
                                color: kOnAccent,
                                fontWeight: FontWeight.w900,
                                fontSize: 11,
                                letterSpacing: 0.6,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ),
          const SizedBox(height: 14),
          const SubscriptionBanner(),
          // UPI & payments — prominent, admin edits, others read-only.
          FadeSlideIn(index: 3, child: _upiCard()),
          const SizedBox(height: 14),
          // Appearance
          FadeSlideIn(
            index: 4,
            child: _card(
              title: L.t('appearance'),
              subtitle: L.t('appearanceSub'),
              children: [
                Row(
                  children: [
                    Expanded(
                      child: _segment(
                        Icons.light_mode_rounded,
                        L.t('themeLight'),
                        !prefs.dark,
                        () => prefs.setDark(false),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: _segment(
                        Icons.dark_mode_rounded,
                        L.t('themeDark'),
                        prefs.dark,
                        () => prefs.setDark(true),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),
                Text(
                  L.t('accentWord'),
                  style: const TextStyle(fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    for (final (choice, color, label) in [
                      (
                        AccentChoice.black,
                        const Color(0xFF111111),
                        L.t('accentBlack'),
                      ),
                      (
                        AccentChoice.orange,
                        const Color(0xFFF97316),
                        L.t('accentOrange'),
                      ),
                      (
                        AccentChoice.green,
                        const Color(0xFF16A34A),
                        L.t('accentGreen'),
                      ),
                      (
                        AccentChoice.blue,
                        const Color(0xFF2563EB),
                        L.t('accentBlue'),
                      ),
                    ])
                      Expanded(
                        child: PressScale(
                          onTap: () => prefs.setAccent(choice),
                          child: Column(
                            children: [
                              AnimatedContainer(
                                duration: const Duration(milliseconds: 260),
                                width: 52,
                                height: 52,
                                decoration: BoxDecoration(
                                  color: color,
                                  shape: BoxShape.circle,
                                  border: Border.all(
                                    color: prefs.accent == choice
                                        ? kInk
                                        : kCardBorder,
                                    width: prefs.accent == choice ? 3 : 1.4,
                                  ),
                                ),
                                child: prefs.accent == choice
                                    ? const Icon(
                                        Icons.check_rounded,
                                        color: Colors.white,
                                        size: 24,
                                      )
                                    : null,
                              ),
                              const SizedBox(height: 6),
                              Text(
                                label,
                                style: TextStyle(
                                  fontSize: 12,
                                  fontWeight: prefs.accent == choice
                                      ? FontWeight.w900
                                      : FontWeight.w500,
                                  color:
                                      prefs.accent == choice ? kInk : kGreyText,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          // Language
          FadeSlideIn(
            index: 5,
            child: _card(
              title: L.t('language'),
              subtitle: L.t('languageSub'),
              children: const [LanguageSelector()],
            ),
          ),
          const SizedBox(height: 14),
          // Sound / vibration / text size
          FadeSlideIn(
            index: 6,
            child: Card(
              child: Column(
                children: [
                  SwitchListTile(
                    secondary: Icon(Icons.volume_up_rounded, color: kInk),
                    title: Text(
                      L.t('soundWord'),
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    subtitle: Text(L.t('soundSub')),
                    value: prefs.sound,
                    onChanged: (v) async {
                      await prefs.setSound(v);
                      if (v) Sounds.play(AppSound.ding);
                    },
                  ),
                  Divider(height: 1, indent: 74, color: kCardBorder),
                  SwitchListTile(
                    secondary: Icon(Icons.vibration_rounded, color: kInk),
                    title: Text(
                      L.t('vibrationWord'),
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    subtitle: Text(L.t('vibrationSub')),
                    value: prefs.vibration,
                    onChanged: (v) async {
                      await prefs.setVibration(v);
                      if (v) Sounds.buzz();
                    },
                  ),
                  Divider(height: 1, indent: 74, color: kCardBorder),
                  Padding(
                    padding: const EdgeInsets.fromLTRB(19, 14, 19, 18),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          L.t('textSize'),
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        const SizedBox(height: 11),
                        Row(
                          children: [
                            for (final (scale, label) in [
                              (0.9, L.t('textSmall')),
                              (1.0, L.t('textNormal')),
                              (1.15, L.t('textLarge')),
                            ]) ...[
                              Expanded(
                                child: PressScale(
                                  onTap: () => prefs.setTextScale(scale),
                                  child: AnimatedContainer(
                                    duration: const Duration(
                                      milliseconds: 260,
                                    ),
                                    padding: const EdgeInsets.symmetric(
                                      vertical: 12,
                                    ),
                                    decoration: BoxDecoration(
                                      color: prefs.textScale == scale
                                          ? kAccent
                                          : kSoft,
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      label,
                                      textAlign: TextAlign.center,
                                      style: TextStyle(
                                        color: prefs.textScale == scale
                                            ? kOnAccent
                                            : kInk,
                                        fontWeight: FontWeight.w800,
                                        fontSize: 13 * scale,
                                      ),
                                    ),
                                  ),
                                ),
                              ),
                              if (scale != 1.15) const SizedBox(width: 10),
                            ],
                          ],
                        ),
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          // Open/close + PIN
          FadeSlideIn(
            index: 7,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                OpenStatusBanner(onChanged: _refresh),
                if (_isAdmin) ...[
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _note,
                          decoration: InputDecoration(
                            hintText: L.t('hoursNote'),
                            fillColor: kCard,
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      FilledButton(
                        onPressed: () async {
                          try {
                            await Api.instance.setOpenStatus(
                              note: _note.text.trim(),
                            );
                            await _refresh();
                          } catch (e) {
                            if (context.mounted) {
                              showSnack(context, e.toString(), error: true);
                            }
                          }
                        },
                        child: Text(L.t('save')),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Card(
                    child: SwitchListTile(
                      title: Text(
                        L.t('pinMode'),
                        style: const TextStyle(fontWeight: FontWeight.w800),
                      ),
                      subtitle: Text(L.t('pinModeSub')),
                      value: Api.instance.pinModeEnabled,
                      onChanged: (v) async {
                        try {
                          await Api.instance.setPinMode(v);
                          await _refresh();
                        } catch (e) {
                          if (context.mounted) {
                            showSnack(context, e.toString(), error: true);
                          }
                        }
                      },
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),
          FadeSlideIn(index: 8, child: _brandingCard()),
          if (_printing != null) ...[
            const SizedBox(height: 14),
            FadeSlideIn(index: 9, child: _printingCard()),
          ],
          if (_isAdmin) ...[
            const SizedBox(height: 14),
            FadeSlideIn(index: 10, child: _restaurantCard()),
          ],
          if (Api.instance.staff?.canBill ?? false) ...[
            const SizedBox(height: 14),
            FadeSlideIn(
              index: 11,
              child: Card(
                child: _row(
                  Icons.bar_chart_rounded,
                  L.t('reports'),
                  L.t('reportsSub'),
                  () => Navigator.push(
                    context,
                    MaterialPageRoute<void>(
                      builder: (_) => const ReportsScreen(),
                    ),
                  ),
                ),
              ),
            ),
          ],
          const SizedBox(height: 14),
          // Server URL
          FadeSlideIn(
            index: 12,
            child: _card(
              title: L.t('serverUrl'),
              subtitle: L.t('serverUrlSub'),
              children: [
                TextField(
                  controller: _url,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.dns_outlined),
                  ),
                ),
                const SizedBox(height: 14),
                PressScale(
                  child: FilledButton(
                    onPressed: _saveUrl,
                    child: Text(L.t('save')),
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
          // Help / privacy / terms / about + logout
          FadeSlideIn(
            index: 13,
            child: Card(
              child: Column(
                children: [
                  _row(
                    Icons.help_outline_rounded,
                    L.t('helpWord'),
                    '',
                    () => _openInfo('help'),
                  ),
                  Divider(height: 1, indent: 74, color: kCardBorder),
                  _row(
                    Icons.privacy_tip_outlined,
                    L.t('privacyWord'),
                    '',
                    () => _openInfo('privacy'),
                  ),
                  Divider(height: 1, indent: 74, color: kCardBorder),
                  _row(
                    Icons.description_outlined,
                    L.t('termsWord'),
                    '',
                    () => _openInfo('terms'),
                  ),
                  Divider(height: 1, indent: 74, color: kCardBorder),
                  _row(
                    Icons.info_outline_rounded,
                    L.t('aboutWord'),
                    L.f('versionWord', {'v': '1.3.0'}),
                    () => _openInfo('about'),
                  ),
                  Divider(height: 1, indent: 74, color: kCardBorder),
                  PressScale(
                    onTap: _confirmLogout,
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(17, 14, 17, 14),
                      child: Row(
                        children: [
                          Container(
                            width: 44,
                            height: 44,
                            decoration: BoxDecoration(
                              color: const Color(
                                0xFFDC2626,
                              ).withValues(alpha: 0.1),
                              shape: BoxShape.circle,
                            ),
                            child: const Icon(
                              Icons.logout_rounded,
                              color: Color(0xFFDC2626),
                            ),
                          ),
                          const SizedBox(width: 13),
                          Text(
                            L.t('logout'),
                            style: const TextStyle(
                              color: Color(0xFFDC2626),
                              fontWeight: FontWeight.w800,
                              fontSize: 15,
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
          const SizedBox(height: 18),
          Text(
            L.t('settingsFoot'),
            style: TextStyle(color: kGreyText, fontSize: 12),
            textAlign: TextAlign.center,
          ),
        ],
      ),
    );
  }

  void _openInfo(String kind) => Navigator.push(
        context,
        MaterialPageRoute<void>(builder: (_) => InfoScreen(kind: kind)),
      );

  Widget _card({
    required String title,
    required String subtitle,
    required List<Widget> children,
  }) =>
      Card(
        child: Padding(
          padding: const EdgeInsets.all(19),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                title,
                style:
                    const TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
              ),
              const SizedBox(height: 4),
              Text(subtitle, style: TextStyle(color: kGreyText, fontSize: 13)),
              const SizedBox(height: 15),
              ...children,
            ],
          ),
        ),
      );

  Widget _segment(
    IconData icon,
    String label,
    bool selected,
    VoidCallback onTap,
  ) =>
      PressScale(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 260),
          padding: const EdgeInsets.symmetric(vertical: 13),
          decoration: BoxDecoration(
            color: selected ? kAccent : kSoft,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 18, color: selected ? kOnAccent : kInk),
              const SizedBox(width: 7),
              Text(
                label,
                style: TextStyle(
                  color: selected ? kOnAccent : kInk,
                  fontWeight: FontWeight.w800,
                  fontSize: 13.5,
                ),
              ),
            ],
          ),
        ),
      );

  Widget _row(
          IconData icon, String title, String subtitle, VoidCallback onTap) =>
      PressScale(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(17, 13, 17, 13),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(color: kSoft, shape: BoxShape.circle),
                child: Icon(icon, color: kInk),
              ),
              const SizedBox(width: 13),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(fontWeight: FontWeight.w800),
                    ),
                    if (subtitle.isNotEmpty)
                      Text(
                        subtitle,
                        style: TextStyle(color: kGreyText, fontSize: 12.5),
                      ),
                  ],
                ),
              ),
              Icon(Icons.chevron_right_rounded, color: kGreyText),
            ],
          ),
        ),
      );

  Widget _upiCard() {
    final pay = _pay;
    final methods = Api.instance.paymentMethods;
    final upiReady = pay?.upiReady ?? (methods['upi'] ?? false);
    return Card(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(24),
        side: BorderSide(
          color: upiReady ? kCardBorder : kOrange,
          width: upiReady ? 1 : 1.6,
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.all(19),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 46,
                  height: 46,
                  decoration: BoxDecoration(
                    color: kAccent,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.qr_code_2_rounded,
                    color: kOnAccent,
                    size: 24,
                  ),
                ),
                const SizedBox(width: 13),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        L.t('upiSettings'),
                        style: const TextStyle(
                          fontSize: 17,
                          fontWeight: FontWeight.w900,
                        ),
                      ),
                      Text(
                        L.t('upiSettingsSub'),
                        style: TextStyle(color: kGreyText, fontSize: 12.5),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (!upiReady) ...[
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.symmetric(
                  horizontal: 14,
                  vertical: 10,
                ),
                decoration: BoxDecoration(
                  color: kOrange.withValues(alpha: 0.12),
                  borderRadius: BorderRadius.circular(16),
                ),
                child: Row(
                  children: [
                    const Icon(
                      Icons.warning_amber_rounded,
                      color: Color(0xFFC2410C),
                      size: 19,
                    ),
                    const SizedBox(width: 9),
                    Expanded(
                      child: Text(
                        L.t('upiNotSet'),
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ],
            const SizedBox(height: 14),
            if (_isAdmin && pay != null) ...[
              TextField(
                controller: _upiId,
                keyboardType: TextInputType.emailAddress,
                decoration: InputDecoration(
                  hintText: L.t('upiIdHint'),
                  prefixIcon: const Icon(Icons.alternate_email_rounded),
                ),
              ),
              const SizedBox(height: 6),
              _paySwitch(
                L.t('acceptUpi'),
                pay.acceptUpi,
                (v) => setState(
                  () => _pay = PaymentSettings(
                    upiId: pay.upiId,
                    acceptUpi: v,
                    acceptCash: pay.acceptCash,
                    acceptCard: pay.acceptCard,
                  ),
                ),
              ),
              _paySwitch(
                L.t('acceptCash'),
                pay.acceptCash,
                (v) => setState(
                  () => _pay = PaymentSettings(
                    upiId: pay.upiId,
                    acceptUpi: pay.acceptUpi,
                    acceptCash: v,
                    acceptCard: pay.acceptCard,
                  ),
                ),
              ),
              _paySwitch(
                L.t('acceptCard'),
                pay.acceptCard,
                (v) => setState(
                  () => _pay = PaymentSettings(
                    upiId: pay.upiId,
                    acceptUpi: pay.acceptUpi,
                    acceptCash: pay.acceptCash,
                    acceptCard: v,
                  ),
                ),
              ),
              const SizedBox(height: 10),
              PressScale(
                child: FilledButton(
                  onPressed: _savingPay ? null : _savePayment,
                  child: Text(L.t('save')),
                ),
              ),
            ] else ...[
              Text(
                '${L.t('acceptUpi')}: ${methods['upi'] == true ? '✓' : '—'}   '
                '${L.t('acceptCash')}: ${methods['cash'] == true ? '✓' : '—'}   '
                '${L.t('acceptCard')}: ${methods['card'] == true ? '✓' : '—'}',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 6),
              Text(
                L.t('adminOnlyNote'),
                style: TextStyle(color: kGreyText, fontSize: 12.5),
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _paySwitch(String label, bool value, ValueChanged<bool> onChanged) =>
      SwitchListTile(
        contentPadding: EdgeInsets.zero,
        title: Text(label, style: const TextStyle(fontWeight: FontWeight.w700)),
        value: value,
        onChanged: onChanged,
      );

  Widget _brandingCard() {
    final b = Api.instance.branding;
    return _card(
      title: L.t('brandingWord'),
      subtitle: L.t('brandingSub'),
      children: [
        Row(
          children: [
            _logoPreview(b.logoUrl),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    L.t('logoWord'),
                    style: const TextStyle(fontWeight: FontWeight.w800),
                  ),
                  Text(
                    b.logoUrl == null ? '—' : '✓',
                    style: TextStyle(color: kGreyText, fontSize: 12.5),
                  ),
                ],
              ),
            ),
            if (_isAdmin) ...[
              OutlinedButton(
                onPressed: _savingBrand ? null : _pickLogo,
                child: Text(L.t('changeLogo')),
              ),
              if (b.logoUrl != null)
                IconButton(
                  icon: const Icon(Icons.delete_outline_rounded),
                  color: const Color(0xFFDC2626),
                  tooltip: L.t('removeLogo'),
                  onPressed: _savingBrand
                      ? null
                      : () => _saveBranding(clearLogo: true),
                ),
            ],
          ],
        ),
        const SizedBox(height: 14),
        if (_isAdmin) ...[
          TextField(
            controller: _footer,
            maxLength: 120,
            decoration: InputDecoration(hintText: L.t('footerHint')),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _gstin,
            maxLength: 15,
            textCapitalization: TextCapitalization.characters,
            decoration: InputDecoration(hintText: L.t('gstinHint')),
          ),
          const SizedBox(height: 12),
          PressScale(
            child: FilledButton(
              onPressed: _savingBrand ? null : () => _saveBranding(),
              child: Text(L.t('save')),
            ),
          ),
        ] else ...[
          Text(
            '${b.receiptFooter ?? 'HAVE A NICE DAY!'}'
            '${b.gstin != null ? '\nGSTIN: ${b.gstin}' : ''}',
            style: const TextStyle(fontWeight: FontWeight.w700),
          ),
          const SizedBox(height: 6),
          Text(
            L.t('adminOnlyNote'),
            style: TextStyle(color: kGreyText, fontSize: 12.5),
          ),
        ],
      ],
    );
  }

  Widget _logoPreview(String? logoUrl) {
    Widget child = const LogoMark(size: 56);
    if (logoUrl != null && logoUrl.startsWith('data:image')) {
      try {
        child = ClipRRect(
          borderRadius: BorderRadius.circular(16),
          child: Image.memory(
            base64Decode(logoUrl.substring(logoUrl.indexOf(',') + 1)),
            width: 56,
            height: 56,
            fit: BoxFit.cover,
            errorBuilder: (_, __, ___) => const LogoMark(size: 56),
          ),
        );
      } catch (_) {}
    } else if (logoUrl != null && logoUrl.startsWith('http')) {
      child = ClipRRect(
        borderRadius: BorderRadius.circular(16),
        child: Image.network(
          logoUrl,
          width: 56,
          height: 56,
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => const LogoMark(size: 56),
        ),
      );
    }
    return child;
  }

  Widget _printingCard() {
    final p = _printing!;
    Widget toggle(String key, String label) => SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title:
              Text(label, style: const TextStyle(fontWeight: FontWeight.w700)),
          value: p[key] == true,
          onChanged: _isAdmin
              ? (v) => setState(() => _printing = {...p, key: v})
              : null,
        );
    return _card(
      title: L.t('printingWord'),
      subtitle: _isAdmin ? L.t('brandingSub') : L.t('adminOnlyNote'),
      children: [
        Row(
          children: [
            for (final size in ['58', '80', 'a4']) ...[
              Expanded(
                child: PressScale(
                  onTap: _isAdmin
                      ? () => setState(
                            () => _printing = {...p, 'printPaperSize': size},
                          )
                      : null,
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 240),
                    padding: const EdgeInsets.symmetric(vertical: 11),
                    decoration: BoxDecoration(
                      color: p['printPaperSize'] == size ? kAccent : kSoft,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      size == 'a4' ? 'A4' : '$size mm',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: p['printPaperSize'] == size ? kOnAccent : kInk,
                        fontWeight: FontWeight.w800,
                        fontSize: 13,
                      ),
                    ),
                  ),
                ),
              ),
              if (size != 'a4') const SizedBox(width: 8),
            ],
          ],
        ),
        const SizedBox(height: 8),
        toggle('printShowLogo', L.t('printShowLogo')),
        toggle('printShowGstin', L.t('printShowGstin')),
        toggle('printShowTableOrder', L.t('printShowTable')),
        toggle('printDuplicateWatermark', L.t('printWatermark')),
        toggle('printAutoBill', L.t('printAutoBill')),
        toggle('printAutoKot', L.t('printAutoKot')),
        if (_isAdmin) ...[
          const SizedBox(height: 8),
          TextField(
            controller: _printHeader,
            maxLength: 120,
            decoration: InputDecoration(
              hintText: L.t('printHeaderHint'),
            ),
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _maxPrints,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: L.t('maxPrints'),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _copies,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(labelText: L.t('copiesWord')),
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _maxQtyItem,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: L.t('maxQtyItem'),
                  ),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: TextField(
                  controller: _maxQtyOrder,
                  keyboardType: TextInputType.number,
                  decoration: InputDecoration(
                    labelText: L.t('maxQtyOrder'),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 12),
          PressScale(
            child: FilledButton(
              onPressed: _savingPrint ? null : _savePrinting,
              child: Text(L.t('save')),
            ),
          ),
        ],
      ],
    );
  }

  Widget _restaurantCard() => _card(
        title: L.t('restaurantWord'),
        subtitle: L.t('adminOnlyNote'),
        children: [
          TextField(
            controller: _restName,
            decoration: InputDecoration(hintText: L.t('restNameHint')),
          ),
          const SizedBox(height: 10),
          TextField(
            controller: _gstRate,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(hintText: L.t('gstRateHint')),
          ),
          const SizedBox(height: 12),
          PressScale(
            child: FilledButton(
              onPressed: () async {
                final rate = double.tryParse(_gstRate.text.trim());
                try {
                  await Api.instance.saveRestaurantSettings(
                    name: _restName.text.trim(),
                    gstRateBps: rate == null ? null : (rate * 100).round(),
                  );
                  await _refresh();
                  if (mounted) showSnack(context, L.t('restSaved'));
                } catch (e) {
                  if (mounted) showSnack(context, e.toString(), error: true);
                }
              },
              child: Text(L.t('save')),
            ),
          ),
        ],
      );
}
