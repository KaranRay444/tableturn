import 'package:flutter/material.dart';

import '../api.dart';
import '../theme.dart';
import '../widgets/common.dart';

class SettingsScreen extends StatefulWidget {
  final VoidCallback onLoggedOut;
  const SettingsScreen({super.key, required this.onLoggedOut});
  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  late final _url = TextEditingController(text: Api.instance.baseUrl);

  Future<void> _saveUrl() async {
    var url = _url.text.trim();
    if (!url.startsWith('http')) url = 'https://$url';
    await Api.instance.setBaseUrl(url);
    Api.instance.connectSocket();
    if (mounted) {
      showSnack(context, 'Server URL save ho gaya: ${Api.instance.baseUrl}');
    }
  }

  @override
  Widget build(BuildContext context) {
    final staff = Api.instance.staff;
    return ListView(
      padding: const EdgeInsets.fromLTRB(18, 14, 18, 28),
      children: [
        const FadeSlideIn(
          child: GreetingHeader(
            title: 'Settings',
            subtitle: 'Account aur server',
          ),
        ),
        const SizedBox(height: 20),
        const FadeSlideIn(
          index: 1,
          child: TwoToneHeadline(black: 'Your place, ', grey: 'your rules'),
        ),
        const SizedBox(height: 18),
        FadeSlideIn(
          index: 2,
          child: Card(
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(28),
              side: const BorderSide(color: kCardBorder),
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
                          style: const TextStyle(color: kGreyText),
                        ),
                        const SizedBox(height: 9),
                        Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 11,
                            vertical: 5,
                          ),
                          decoration: BoxDecoration(
                            color: kInk,
                            borderRadius: BorderRadius.circular(999),
                          ),
                          child: Text(
                            (staff?.role ?? '').toUpperCase(),
                            style: const TextStyle(
                              color: Colors.white,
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
        FadeSlideIn(
          index: 3,
          child: Card(
            child: Padding(
              padding: const EdgeInsets.all(19),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'Server URL',
                    style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                  ),
                  const SizedBox(height: 4),
                  const Text(
                    'TableTurn backend ka address. Default live server hai.',
                    style: TextStyle(color: kGreyText, fontSize: 13),
                  ),
                  const SizedBox(height: 15),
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
                      child: const Text('Save karo'),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
        const SizedBox(height: 14),
        FadeSlideIn(
          index: 4,
          child: Card(
            child: Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(17, 14, 17, 14),
                  child: Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: const BoxDecoration(
                          color: kCream,
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.info_outline_rounded,
                          color: kInk,
                        ),
                      ),
                      const SizedBox(width: 13),
                      const Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              'TableTurn Restaurant',
                              style: TextStyle(fontWeight: FontWeight.w800),
                            ),
                            Text(
                              'Version 1.1.0  •  in.karanrajbhar.tableturn',
                              style: TextStyle(color: kGreyText, fontSize: 12.5),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1, indent: 74),
                PressScale(
                  onTap: () async {
                    await Api.instance.logout();
                    widget.onLoggedOut();
                  },
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(17, 14, 17, 14),
                    child: Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: const Color(0xFFDC2626).withValues(
                              alpha: 0.1,
                            ),
                            shape: BoxShape.circle,
                          ),
                          child: const Icon(
                            Icons.logout_rounded,
                            color: Color(0xFFDC2626),
                          ),
                        ),
                        const SizedBox(width: 13),
                        const Text(
                          'Logout',
                          style: TextStyle(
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
        const Text(
          'Demo logins: admin / waiter / kitchen / cashier @tableturn.demo, password demo1234. Role ke hisaab se buttons dikhte hain.',
          style: TextStyle(color: kGreyText, fontSize: 12),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}
