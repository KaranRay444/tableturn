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
    if (mounted)
      showSnack(context, 'Server URL save ho gaya: ${Api.instance.baseUrl}');
  }

  @override
  Widget build(BuildContext context) {
    final staff = Api.instance.staff;
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Row(
              children: [
                const LogoMark(size: 56),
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
                        ),
                      ),
                      Text(
                        staff?.email ?? '',
                        style: TextStyle(color: Colors.grey.shade700),
                      ),
                      const SizedBox(height: 6),
                      Chip(
                        label: Text(
                          (staff?.role ?? '').toUpperCase(),
                          style: const TextStyle(
                            fontWeight: FontWeight.w800,
                            fontSize: 11,
                          ),
                        ),
                        backgroundColor: kOrange.withValues(alpha: 0.14),
                        visualDensity: VisualDensity.compact,
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const Text(
                  'Server URL',
                  style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                ),
                const SizedBox(height: 4),
                Text(
                  'TableTurn backend ka address. Default live server hai.',
                  style: TextStyle(color: Colors.grey.shade600, fontSize: 13),
                ),
                const SizedBox(height: 14),
                TextField(
                  controller: _url,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(
                    prefixIcon: Icon(Icons.dns_outlined),
                  ),
                ),
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: _saveUrl,
                  child: const Text('Save karo'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 16),
        Card(
          child: Column(
            children: [
              const ListTile(
                leading: Icon(Icons.info_outline, color: kOrange),
                title: Text('TableTurn Restaurant'),
                subtitle: Text('Version 1.0.0  •  in.karanrajbhar.tableturn'),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.logout, color: Colors.red),
                title: const Text(
                  'Logout',
                  style: TextStyle(
                    color: Colors.red,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                onTap: () async {
                  await Api.instance.logout();
                  widget.onLoggedOut();
                },
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Text(
          'Demo logins: admin / waiter / kitchen / cashier @tableturn.demo, password demo1234. Role ke hisaab se buttons dikhte hain.',
          style: TextStyle(color: Colors.grey.shade600, fontSize: 12),
          textAlign: TextAlign.center,
        ),
      ],
    );
  }
}
