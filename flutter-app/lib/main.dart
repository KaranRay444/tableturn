import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'api.dart';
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
  await Api.instance.load();
  if (Api.instance.loggedIn) Api.instance.connectSocket();
  runApp(const TableTurnApp());
}

class TableTurnApp extends StatelessWidget {
  const TableTurnApp({super.key});
  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'TableTurn',
    debugShowCheckedModeBanner: false,
    theme: appTheme(),
    home: const RootScreen(),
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
        body: Container(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              colors: [kCharcoal, Color(0xFF431407)],
              begin: Alignment.topCenter,
              end: Alignment.bottomCenter,
            ),
          ),
          child: const Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                LogoMark(size: 104),
                SizedBox(height: 20),
                Text(
                  'TableTurn',
                  style: TextStyle(
                    color: Colors.white,
                    fontSize: 36,
                    fontWeight: FontWeight.w900,
                  ),
                ),
                SizedBox(height: 8),
                Text(
                  'QR ordering  •  Kitchen  •  Billing',
                  style: TextStyle(
                    color: Colors.orangeAccent,
                    fontSize: 14,
                    fontWeight: FontWeight.w600,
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

    final titles = [
      'Dashboard',
      'Kitchen Board',
      'Tables',
      'Table QR Codes',
      'Menu',
      'Settings',
    ];
    final screens = [
      DashboardScreen(goTab: (t) => setState(() => _tab = t)),
      const KitchenScreen(),
      const TablesScreen(),
      const QrScreen(),
      const MenuScreen(),
      SettingsScreen(onLoggedOut: () => setState(() => _tab = 0)),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const LogoMark(size: 34),
            const SizedBox(width: 12),
            Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(titles[_tab], style: const TextStyle(fontSize: 18)),
                Text(
                  '${Api.instance.restaurantName}  •  ${Api.instance.staff?.role ?? ''}',
                  style: TextStyle(
                    color: Colors.orange.shade200,
                    fontSize: 11,
                    fontWeight: FontWeight.w600,
                  ),
                ),
              ],
            ),
          ],
        ),
        actions: [
          ValueListenableBuilder<int>(
            valueListenable: Api.instance.liveTick,
            builder: (_, __, ___) => IconButton(
              icon: const Icon(Icons.refresh),
              tooltip: 'Refresh',
              onPressed: () => Api.instance.liveTick.value++,
            ),
          ),
        ],
        systemOverlayStyle: SystemUiOverlayStyle.light,
      ),
      body: Column(
        children: [
          const OfflineBanner(),
          Expanded(
            child: IndexedStack(index: _tab, children: screens),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tab,
        onDestinationSelected: (i) => setState(() => _tab = i),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard, color: kOrange),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.soup_kitchen_outlined),
            selectedIcon: Icon(Icons.soup_kitchen, color: kOrange),
            label: 'Kitchen',
          ),
          NavigationDestination(
            icon: Icon(Icons.table_restaurant_outlined),
            selectedIcon: Icon(Icons.table_restaurant, color: kOrange),
            label: 'Tables',
          ),
          NavigationDestination(
            icon: Icon(Icons.qr_code_2_outlined),
            selectedIcon: Icon(Icons.qr_code_2, color: kOrange),
            label: 'QR',
          ),
          NavigationDestination(
            icon: Icon(Icons.restaurant_menu_outlined),
            selectedIcon: Icon(Icons.restaurant_menu, color: kOrange),
            label: 'Menu',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings, color: kOrange),
            label: 'Settings',
          ),
        ],
      ),
    );
  }
}
