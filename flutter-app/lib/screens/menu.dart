import 'package:flutter/material.dart';

import '../api.dart';
import '../models.dart';
import '../theme.dart';
import '../widgets/common.dart';

class MenuScreen extends StatefulWidget {
  const MenuScreen({super.key});
  @override
  State<MenuScreen> createState() => _MenuScreenState();
}

class _MenuScreenState extends State<MenuScreen> {
  List<MenuItem> _items = [];
  String? _error;
  bool _loading = true;
  String _query = '';
  String? _category;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final items = await Api.instance.menu();
      if (!mounted) return;
      setState(() {
        _items = items;
        _error = null;
        _loading = false;
      });
    } catch (e) {
      if (mounted)
        setState(() {
          _error = e.toString();
          _loading = false;
        });
    }
  }

  Future<void> _toggle(MenuItem item, bool value) async {
    setState(
      () => _items = _items
          .map(
            (i) => i.id == item.id
                ? MenuItem(
                    id: i.id,
                    name: i.name,
                    category: i.category,
                    description: i.description,
                    pricePaise: i.pricePaise,
                    isAvailable: value,
                    isVeg: i.isVeg,
                    spiceLevel: i.spiceLevel,
                    prepMinutes: i.prepMinutes,
                  )
                : i,
          )
          .toList(),
    );
    try {
      await Api.instance.setAvailability(item.id, value);
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
      _load();
    }
  }

  Future<void> _edit({MenuItem? item}) async {
    final name = TextEditingController(text: item?.name ?? '');
    final desc = TextEditingController(text: item?.description ?? '');
    final price = TextEditingController(
      text: item == null ? '' : (item.pricePaise / 100).toStringAsFixed(0),
    );
    final category = TextEditingController(text: item?.category ?? 'Main');
    bool isVeg = item?.isVeg ?? true;
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) => Padding(
          padding: EdgeInsets.fromLTRB(
            20,
            20,
            20,
            MediaQuery.of(ctx).viewInsets.bottom + 24,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                item == null ? 'Naya item add karo' : 'Item edit karo',
                style: const TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                ),
              ),
              const SizedBox(height: 16),
              TextField(
                controller: name,
                decoration: const InputDecoration(labelText: 'Item name'),
              ),
              const SizedBox(height: 12),
              TextField(
                controller: desc,
                decoration: const InputDecoration(
                  labelText: 'Description (optional)',
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: price,
                      keyboardType: TextInputType.number,
                      decoration: const InputDecoration(
                        labelText: 'Price ₹',
                        prefixText: '₹ ',
                      ),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    child: TextField(
                      controller: category,
                      decoration: const InputDecoration(labelText: 'Category'),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Row(
                  children: [
                    VegDot(isVeg: isVeg),
                    const SizedBox(width: 10),
                    Text(isVeg ? 'Veg' : 'Non-veg'),
                  ],
                ),
                value: isVeg,
                activeThumbColor: const Color(0xFF16A34A),
                onChanged: (v) => setSheet(() => isVeg = v),
              ),
              const SizedBox(height: 12),
              FilledButton(
                onPressed: () => Navigator.pop(ctx, true),
                child: Text(item == null ? 'Add karo' : 'Save karo'),
              ),
            ],
          ),
        ),
      ),
    );
    if (saved != true) return;
    final pricePaise = ((double.tryParse(price.text.trim()) ?? 0) * 100)
        .round();
    if (name.text.trim().isEmpty || pricePaise <= 0) {
      if (mounted)
        showSnack(context, 'Name aur sahi price bharo.', error: true);
      return;
    }
    final body = {
      'name': name.text.trim(),
      'description': desc.text.trim().isEmpty ? null : desc.text.trim(),
      'pricePaise': pricePaise,
      'category': category.text.trim().isEmpty ? 'Main' : category.text.trim(),
      'isVeg': isVeg,
    };
    try {
      if (item == null) {
        await Api.instance.createMenuItem(body);
      } else {
        await Api.instance.updateMenuItem(item.id, body);
      }
      await _load();
      if (mounted) showSnack(context, 'Menu update ho gaya.');
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading)
      return const Center(child: CircularProgressIndicator(color: kOrange));
    if (_error != null && _items.isEmpty)
      return ErrorState(message: _error!, onRetry: _load);
    final categories = _items.map((i) => i.category).toSet().toList()..sort();
    final filtered = _items
        .where(
          (i) =>
              (_category == null || i.category == _category) &&
              i.name.toLowerCase().contains(_query.toLowerCase()),
        )
        .toList();
    final isAdmin = Api.instance.staff?.isAdmin ?? false;

    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: isAdmin
          ? FloatingActionButton.extended(
              onPressed: () => _edit(),
              backgroundColor: kOrange,
              foregroundColor: Colors.white,
              icon: const Icon(Icons.add),
              label: const Text('Item'),
            )
          : null,
      body: RefreshIndicator(
        color: kOrange,
        onRefresh: _load,
        child: ListView(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 90),
          children: [
            TextField(
              onChanged: (v) => setState(() => _query = v),
              decoration: const InputDecoration(
                hintText: 'Item search karo…',
                prefixIcon: Icon(Icons.search),
              ),
            ),
            const SizedBox(height: 12),
            SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  ChoiceChip(
                    label: const Text('Sab'),
                    selected: _category == null,
                    onSelected: (_) => setState(() => _category = null),
                    selectedColor: kOrange.withValues(alpha: 0.18),
                  ),
                  ...categories.map(
                    (c) => Padding(
                      padding: const EdgeInsets.only(left: 8),
                      child: ChoiceChip(
                        label: Text(c),
                        selected: _category == c,
                        onSelected: (_) => setState(() => _category = c),
                        selectedColor: kOrange.withValues(alpha: 0.18),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            if (filtered.isEmpty)
              const EmptyState(
                icon: Icons.restaurant_menu,
                title: 'Koi item nahi mila',
                subtitle: 'Search ya category badal ke dekho.',
              )
            else
              ...filtered.map(
                (item) => Padding(
                  padding: const EdgeInsets.only(bottom: 10),
                  child: Card(
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(14, 12, 8, 12),
                      child: Row(
                        children: [
                          VegDot(isVeg: item.isVeg),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  item.name,
                                  style: TextStyle(
                                    fontWeight: FontWeight.w700,
                                    fontSize: 15,
                                    color: item.isAvailable
                                        ? null
                                        : Colors.grey,
                                    decoration: item.isAvailable
                                        ? null
                                        : TextDecoration.lineThrough,
                                  ),
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  '${item.category}  •  ${rupees(item.pricePaise)}${item.prepMinutes != null ? '  •  ${item.prepMinutes} min' : ''}${(item.spiceLevel ?? 0) > 0 ? '  •  ${'🌶' * item.spiceLevel!}' : ''}',
                                  style: TextStyle(
                                    color: Colors.grey.shade600,
                                    fontSize: 12,
                                  ),
                                ),
                                if (item.description != null &&
                                    item.description!.isNotEmpty)
                                  Text(
                                    item.description!,
                                    style: TextStyle(
                                      color: Colors.grey.shade600,
                                      fontSize: 12,
                                    ),
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                              ],
                            ),
                          ),
                          if (isAdmin) ...[
                            IconButton(
                              icon: const Icon(Icons.edit_outlined, size: 20),
                              onPressed: () => _edit(item: item),
                            ),
                            Switch(
                              value: item.isAvailable,
                              activeThumbColor: const Color(0xFF16A34A),
                              onChanged: (v) => _toggle(item, v),
                            ),
                          ] else
                            Chip(
                              label: Text(
                                item.isAvailable ? 'Available' : 'Band hai',
                              ),
                              backgroundColor:
                                  (item.isAvailable
                                          ? Colors.green
                                          : Colors.grey)
                                      .withValues(alpha: 0.12),
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}
