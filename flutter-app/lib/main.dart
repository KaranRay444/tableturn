import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'api.dart';
import 'prefs.dart';
import 'i18n.dart';
import 'theme.dart';
import 'widgets/common.dart';
import 'screens/dashboard.dart';
import 'screens/kitchen.dart';
import 'screens/login.dart';
import 'screens/menu.dart';
import 'screens/qr.dart';
import 'screens/settings.dart';
import 'screens/tables.dart';

void main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await L.load();
  await AppPrefs.instance.load();
  await Api.instance.load();
  if (Api.instance.loggedIn) Api.instance.connectSocket();
  runApp(const TableTurnApp());
}

class TableTurnApp extends StatelessWidget {
  const TableTurnApp({super.key});
  @override
  Widget build(BuildContext context) => ListenableBuilder(
        listenable: Listenable.merge([L.lang, AppPrefs.instance.tick]),
        builder: (_, __) => MaterialApp(
          title: 'TableTurn',
          debugShowCheckedModeBanner: false,
          theme: appTheme(),
          // Sane text scaling: respect accessibility, clamp extremes so the
          // reel layout never breaks/overflows.
          builder: (context, child) {
            final mq = MediaQuery.of(context);
            final base = mq.textScaler.scale(1) * AppPrefs.instance.textScale;
            final scaler = TextScaler.linear(base.clamp(0.8, 1.45));
            return MediaQuery(
              data: mq.copyWith(textScaler: scaler),
              child: child ?? const SizedBox.shrink(),
            );
          },
          home: const RootScreen(),
        ),
      );
}

class RootScreen extends StatefulWidget {
  const RootScreen({super.key});
  @override
  State<RootScreen> createState() => _RootScreenState();
}

class _RootScreenState extends State<RootScreen> {
  bool _splash = true;
  int _tab = 0;

  @override
  void initState() {
    super.initState();
    Future.delayed(const Duration(milliseconds: 1100), () {
      if (mounted) setState(() => _splash = false);
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_splash) {
      return Scaffold(
        body: SafeArea(
          child: Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                const FadeSlideIn(child: LogoMark(size: 104)),
                const SizedBox(height: 22),
                const FadeSlideIn(
                  index: 1,
                  child: TwoToneHeadline(
                    black: 'Table',
                    grey: 'Turn',
                    size: 38,
                  ),
                ),
                const SizedBox(height: 8),
                FadeSlideIn(
                  index: 2,
                  child: Text(
                    'QR ordering  •  Kitchen  •  Billing',
                    style: TextStyle(
                      color: kGreyText,
                      fontSize: 14,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      );
    }
    if (!Api.instance.loggedIn) {
      return LoginScreen(onLoggedIn: () => setState(() => _tab = 0));
    }

    final screens = [
      DashboardScreen(goTab: (t) => setState(() => _tab = t)),
      const KitchenScreen(),
      const TablesScreen(),
      const QrScreen(),
      const MenuScreen(),
      SettingsScreen(onLoggedOut: () => setState(() => _tab = 0)),
    ];

    return AnnotatedRegion<SystemUiOverlayStyle>(
      value: AppPrefs.instance.dark
          ? SystemUiOverlayStyle.light
          : SystemUiOverlayStyle.dark,
      child: Scaffold(
        body: SafeArea(
          bottom: false,
          child: Column(
            children: [
              const OfflineBanner(),
              Expanded(
                child: IndexedStack(index: _tab, children: screens),
              ),
            ],
          ),
        ),
        bottomNavigationBar: _FloatingNav(
          index: _tab,
          onTap: (i) => setState(() => _tab = i),
        ),
      ),
    );
  }
}

/// Signature element from the reel: floating black pill bar.
/// Selected tab = expanding white pill (icon + label),
/// the rest = dark grey circles with icon only.
class _FloatingNav extends StatelessWidget {
  final int index;
  final void Function(int) onTap;
  const _FloatingNav({required this.index, required this.onTap});

  static List<(IconData, String)> get _items => <(IconData, String)>[
        (Icons.home_rounded, L.t('home')),
        (Icons.soup_kitchen_rounded, L.t('kitchen')),
        (Icons.table_restaurant_rounded, L.t('tables')),
        (Icons.qr_code_2_rounded, L.t('qr')),
        (Icons.restaurant_menu_rounded, L.t('menu')),
        (Icons.person_rounded, L.t('settings')),
      ];

  @override
  Widget build(BuildContext context) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 6, 14, 12),
          child: Container(
            padding: const EdgeInsets.all(7),
            decoration: BoxDecoration(
              color: const Color(0xFF161616),
              borderRadius: BorderRadius.circular(999),
              boxShadow: [
                BoxShadow(
                  color: Colors.black.withValues(alpha: 0.22),
                  blurRadius: 24,
                  offset: const Offset(0, 10),
                ),
              ],
            ),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                for (var i = 0; i < _items.length; i++)
                  _NavItem(
                    icon: _items[i].$1,
                    label: _items[i].$2,
                    selected: i == index,
                    onTap: () => onTap(i),
                  ),
              ],
            ),
          ),
        ),
      );
}

class _NavItem extends StatelessWidget {
  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;
  const _NavItem({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  // Reel look: white selected pill on the black bar. A coloured accent
  // takes over the pill; black accent keeps the reel's white pill.
  Color get _pillColor =>
      AppPrefs.instance.accent == AccentChoice.black ? Colors.white : kAccent;
  Color get _pillFg => AppPrefs.instance.accent == AccentChoice.black
      ? const Color(0xFF111111)
      : kOnAccent;

  @override
  Widget build(BuildContext context) => GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 380),
          curve: Curves.easeOutCubic,
          height: 46,
          padding: EdgeInsets.symmetric(horizontal: selected ? 16 : 0),
          constraints: BoxConstraints(minWidth: selected ? 0 : 46),
          decoration: BoxDecoration(
            color: selected ? _pillColor : const Color(0xFF2E2E2E),
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(
                icon,
                size: 21,
                color: selected ? _pillFg : const Color(0xFFB8B2A6),
              ),
              AnimatedSize(
                duration: const Duration(milliseconds: 380),
                curve: Curves.easeOutCubic,
                child: selected
                    ? Padding(
                        padding: const EdgeInsets.only(left: 7),
                        child: Text(
                          label,
                          style: TextStyle(
                            color: kOnAccent,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w800,
                          ),
                        ),
                      )
                    : const SizedBox.shrink(),
              ),
            ],
          ),
        ),
      );
}
