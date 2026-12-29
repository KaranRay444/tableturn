import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../platform.dart';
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
  bool _onlyAvailable = false;
  final Set<String> _favourites = {};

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
      if (mounted) {
        setState(() {
          _error = e.toString();
          _loading = false;
        });
      }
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
                    imageUrl: i.imageUrl,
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
    final photoUrl = TextEditingController(text: item?.imageUrl ?? '');
    bool isVeg = item?.isVeg ?? true;
    final categories = _items.map((i) => i.category).toSet().toList()..sort();
    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheet) {
          final pricePaise =
              ((double.tryParse(price.text.trim()) ?? 0) * 100).round();
          return Padding(
            padding: EdgeInsets.fromLTRB(
              22,
              14,
              22,
              MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Center(
                    child: Container(
                      width: 44,
                      height: 5,
                      decoration: BoxDecoration(
                        color: const Color(0xFFE4DCCB),
                        borderRadius: BorderRadius.circular(999),
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                  Center(
                    child: TweenAnimationBuilder<double>(
                      tween: Tween<double>(begin: 0.6, end: 1),
                      duration: const Duration(milliseconds: 500),
                      curve: Curves.elasticOut,
                      builder: (_, s, child) =>
                          Transform.scale(scale: s, child: child),
                      child: MenuPhoto(
                        imageUrl: photoUrl.text,
                        name: name.text.isEmpty ? 'dish' : name.text,
                        category: category.text,
                        size: 104,
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  TwoToneHeadline(
                    black: item == null ? L.t('pickPlate') : L.t('editItem'),
                    grey: item == null ? L.t('newItem') : L.t('changeDetails'),
                    size: 22,
                  ),
                  const SizedBox(height: 18),
                  TextField(
                    controller: name,
                    onChanged: (_) => setSheet(() {}),
                    decoration: InputDecoration(hintText: L.t('itemName')),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: desc,
                    decoration: InputDecoration(hintText: L.t('descOptional')),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: photoUrl.text.startsWith('data:image')
                        ? TextEditingController(text: L.t('photoUploaded'))
                        : photoUrl,
                    onChanged: (_) => setSheet(() {}),
                    keyboardType: TextInputType.url,
                    decoration: InputDecoration(
                      hintText: L.t('photoUrl'),
                      prefixIcon: Icon(Icons.photo_outlined, color: kGreyText),
                    ),
                  ),
                  const SizedBox(height: 10),
                  OutlinedButton.icon(
                    onPressed: () async {
                      final dataUrl = await Platform.pickImageDataUrl();
                      if (dataUrl != null && dataUrl.isNotEmpty) {
                        setSheet(() => photoUrl.text = dataUrl);
                      }
                    },
                    icon: const Icon(Icons.photo_library_outlined),
                    label: Text(
                      photoUrl.text.startsWith('data:image')
                          ? L.t('photoUploaded')
                          : L.t('uploadPhoto'),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: price,
                          keyboardType: TextInputType.number,
                          onChanged: (_) => setSheet(() {}),
                          decoration: InputDecoration(
                            hintText: L.t('price'),
                            prefixText: '₹ ',
                          ),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: TextField(
                          controller: category,
                          decoration: InputDecoration(
                            hintText: L.t('category'),
                          ),
                        ),
                      ),
                    ],
                  ),
                  if (categories.isNotEmpty) ...[
                    const SizedBox(height: 14),
                    Text(
                      L.t('chooseCategory'),
                      style: const TextStyle(
                        fontWeight: FontWeight.w800,
                        fontSize: 13,
                      ),
                    ),
                    const SizedBox(height: 9),
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: categories.map((c) {
                        final selected = category.text == c;
                        return PressScale(
                          onTap: () => setSheet(() => category.text = c),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 280),
                            curve: Curves.easeOutCubic,
                            padding: const EdgeInsets.symmetric(
                              horizontal: 15,
                              vertical: 9,
                            ),
                            decoration: BoxDecoration(
                              color: selected ? kAccent : kSoft,
                              borderRadius: BorderRadius.circular(999),
                            ),
                            child: Text(
                              c,
                              style: TextStyle(
                                color: selected ? kOnAccent : kInk,
                                fontWeight: FontWeight.w700,
                                fontSize: 13,
                              ),
                            ),
                          ),
                        );
                      }).toList(),
                    ),
                  ],
                  const SizedBox(height: 16),
                  Row(
                    children: [
                      Expanded(
                        child: _vegChip(
                          label: L.t('veg'),
                          isVeg: true,
                          selected: isVeg,
                          onTap: () => setSheet(() => isVeg = true),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _vegChip(
                          label: L.t('nonVeg'),
                          isVeg: false,
                          selected: !isVeg,
                          onTap: () => setSheet(() => isVeg = false),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 20),
                  PressScale(
                    child: FilledButton(
                      onPressed: () => Navigator.pop(ctx, true),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Text(item == null ? L.t('addItemBtn') : L.t('save')),
                          const SizedBox(width: 10),
                          AnimatedSwitcher(
                            duration: const Duration(milliseconds: 250),
                            transitionBuilder: (child, anim) =>
                                ScaleTransition(scale: anim, child: child),
                            child: Text(
                              pricePaise > 0 ? rupees(pricePaise) : '₹0',
                              key: ValueKey(pricePaise),
                              style: const TextStyle(
                                fontWeight: FontWeight.w900,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    if (saved != true) return;
    final pricePaise =
        ((double.tryParse(price.text.trim()) ?? 0) * 100).round();
    if (name.text.trim().isEmpty || pricePaise <= 0) {
      if (mounted) {
        showSnack(context, L.t('namePriceError'), error: true);
      }
      return;
    }
    final body = {
      'name': name.text.trim(),
      'description': desc.text.trim().isEmpty ? null : desc.text.trim(),
      'pricePaise': pricePaise,
      'category': category.text.trim().isEmpty ? 'Main' : category.text.trim(),
      'isVeg': isVeg,
      'imageUrl': photoUrl.text.trim().isEmpty ? null : photoUrl.text.trim(),
    };
    try {
      if (item == null) {
        await Api.instance.createMenuItem(body);
      } else {
        await Api.instance.updateMenuItem(item.id, body);
      }
      await _load();
      if (mounted) {
        await showSuccessBox(
          context,
          title: item == null ? L.t('addedToMenu') : L.t('savedMenu'),
          subtitle: '${name.text.trim()}  •  ${rupees(pricePaise)}',
        );
      }
    } catch (e) {
      if (mounted) showSnack(context, e.toString(), error: true);
    }
  }

  Widget _vegChip({
    required String label,
    required bool isVeg,
    required bool selected,
    required VoidCallback onTap,
  }) =>
      PressScale(
        onTap: onTap,
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 280),
          curve: Curves.easeOutCubic,
          padding: const EdgeInsets.symmetric(vertical: 13),
          decoration: BoxDecoration(
            color: selected ? kAccent : kSoft,
            borderRadius: BorderRadius.circular(999),
          ),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              VegDot(isVeg: isVeg),
              const SizedBox(width: 8),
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

  @override
  Widget build(BuildContext context) {
    if (_loading) return const LoadingCards();
    if (_error != null && _items.isEmpty) {
      return ErrorState(message: _error!, onRetry: _load);
    }
    final categories = _items.map((i) => i.category).toSet().toList()..sort();
    final filtered = _items
        .where(
          (i) =>
              (_category == null || i.category == _category) &&
              (!_onlyAvailable || i.isAvailable) &&
              i.name.toLowerCase().contains(_query.toLowerCase()),
        )
        .toList();
    final isAdmin = Api.instance.staff?.isAdmin ?? false;

    return Scaffold(
      backgroundColor: Colors.transparent,
      floatingActionButton: isAdmin
          ? FloatingActionButton.extended(
              onPressed: () => _edit(),
              icon: const Icon(Icons.add_rounded),
              label: const Text(
                'Item',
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
                      title: L.t('menu'),
                      subtitle: L.f('itemsCats', {
                        'n': _items.length,
                        'c': categories.length,
                      }),
                      actions: [
                        CircleIconButton(
                          icon: Icons.refresh_rounded,
                          dark: true,
                          onTap: _load,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 20),
                  FadeSlideIn(
                    index: 1,
                    child: TwoToneHeadline(
                      black: L.t('goodFood'),
                      grey: L.t('madeFresh'),
                    ),
                  ),
                  const SizedBox(height: 18),
                  FadeSlideIn(
                    index: 2,
                    child: Row(
                      children: [
                        Expanded(
                          child: Container(
                            decoration: BoxDecoration(
                              color: kCard,
                              borderRadius: BorderRadius.circular(999),
                              border: Border.all(color: kCardBorder),
                            ),
                            child: TextField(
                              onChanged: (v) => setState(() => _query = v),
                              decoration: InputDecoration(
                                hintText: L.t('searchMenu'),
                                prefixIcon: Icon(
                                  Icons.search_rounded,
                                  color: kGreyText,
                                ),
                                fillColor: kCard,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        // Black circular filter button (reel signature).
                        PressScale(
                          onTap: () =>
                              setState(() => _onlyAvailable = !_onlyAvailable),
                          child: AnimatedContainer(
                            duration: const Duration(milliseconds: 300),
                            curve: Curves.easeOutCubic,
                            width: 54,
                            height: 54,
                            decoration: BoxDecoration(
                              color: _onlyAvailable
                                  ? const Color(0xFF16A34A)
                                  : kAccent,
                              shape: BoxShape.circle,
                            ),
                            child: Icon(
                              _onlyAvailable
                                  ? Icons.check_rounded
                                  : Icons.tune_rounded,
                              color: kOnAccent,
                              size: 23,
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (_onlyAvailable)
                    Padding(
                      padding: const EdgeInsets.only(top: 9, left: 6),
                      child: Text(
                        L.t('onlyAvailable'),
                        style: const TextStyle(
                          color: Color(0xFF16A34A),
                          fontSize: 12,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  const SizedBox(height: 18),
                  FadeSlideIn(
                    index: 3,
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          _categoryTile(
                            label: L.t('all'),
                            icon: Icons.grid_view_rounded,
                            selected: _category == null,
                            onTap: () => setState(() => _category = null),
                          ),
                          ...categories.map(
                            (c) => _categoryTile(
                              label: c,
                              icon: foodIconFor('', c),
                              selected: _category == c,
                              onTap: () => setState(() => _category = c),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                ],
              ),
            ),
            if (filtered.isEmpty)
              SliverToBoxAdapter(
                child: Padding(
                  padding: const EdgeInsets.only(top: 50),
                  child: EmptyState(
                    icon: Icons.restaurant_menu_rounded,
                    title: L.t('noItemFound'),
                    subtitle: L.t('noItemSub'),
                  ),
                ),
              )
            else
              SliverPadding(
                padding: const EdgeInsets.fromLTRB(18, 0, 18, 100),
                sliver: SliverGrid.builder(
                  gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                    crossAxisCount: 2,
                    mainAxisSpacing: 14,
                    crossAxisSpacing: 14,
                    childAspectRatio: 0.68,
                  ),
                  itemCount: filtered.length,
                  itemBuilder: (_, i) => FadeSlideIn(
                    index: i % 8,
                    child: _itemCard(filtered[i], isAdmin),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  Widget _categoryTile({
    required String label,
    required IconData icon,
    required bool selected,
    required VoidCallback onTap,
  }) =>
      Padding(
        padding: const EdgeInsets.only(right: 14),
        child: PressScale(
          onTap: onTap,
          child: SizedBox(
            width: 64,
            child: Column(
              children: [
                AnimatedContainer(
                  duration: const Duration(milliseconds: 320),
                  curve: Curves.easeOutCubic,
                  width: 62,
                  height: 62,
                  decoration: BoxDecoration(
                    color: selected ? kAccent : kCard,
                    borderRadius: BorderRadius.circular(20),
                    border: selected ? null : Border.all(color: kCardBorder),
                  ),
                  child: Icon(
                    icon,
                    size: 27,
                    color: selected ? kOnAccent : kInk,
                  ),
                ),
                const SizedBox(height: 7),
                Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 12.5,
                    fontWeight: selected ? FontWeight.w800 : FontWeight.w500,
                    color: selected ? kInk : kGreyText,
                  ),
                ),
              ],
            ),
          ),
        ),
      );

  Widget _itemCard(MenuItem item, bool isAdmin) {
    final fav = _favourites.contains(item.id);
    return PressScale(
      onTap: isAdmin ? () => _edit(item: item) : null,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(14, 16, 14, 12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Center(
                child: Opacity(
                  opacity: item.isAvailable ? 1 : 0.35,
                  child: MenuPhoto(
                    imageUrl: item.imageUrl,
                    name: item.name,
                    category: item.category,
                    size: 84,
                  ),
                ),
              ),
              const SizedBox(height: 13),
              Text(
                item.name,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  fontWeight: FontWeight.w800,
                  fontSize: 15,
                  letterSpacing: -0.2,
                  color: item.isAvailable ? kInk : kGreyText,
                  decoration:
                      item.isAvailable ? null : TextDecoration.lineThrough,
                ),
              ),
              const SizedBox(height: 4),
              Row(
                children: [
                  Icon(
                    Icons.local_fire_department_outlined,
                    size: 13,
                    color: kGreyText,
                  ),
                  const SizedBox(width: 3),
                  Expanded(
                    child: Text(
                      '${item.category}${item.prepMinutes != null ? '  •  ${item.prepMinutes} min' : ''}${(item.spiceLevel ?? 0) > 0 ? '  •  ${'🌶' * item.spiceLevel!}' : ''}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: kGreyText, fontSize: 11.5),
                    ),
                  ),
                ],
              ),
              const Spacer(),
              Row(
                children: [
                  Text(
                    rupees(item.pricePaise),
                    style: const TextStyle(
                      fontWeight: FontWeight.w900,
                      fontSize: 16,
                    ),
                  ),
                  const Spacer(),
                  VegDot(isVeg: item.isVeg),
                  const SizedBox(width: 9),
                  GestureDetector(
                    onTap: () => setState(() {
                      if (fav) {
                        _favourites.remove(item.id);
                      } else {
                        _favourites.add(item.id);
                      }
                    }),
                    child: AnimatedSwitcher(
                      duration: const Duration(milliseconds: 320),
                      transitionBuilder: (child, anim) =>
                          ScaleTransition(scale: anim, child: child),
                      child: Icon(
                        fav
                            ? Icons.favorite_rounded
                            : Icons.favorite_border_rounded,
                        key: ValueKey(fav),
                        size: 21,
                        color: fav ? kHeartRed : kGreyText,
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 9),
              if (isAdmin)
                Row(
                  children: [
                    Icon(Icons.edit_outlined, size: 15, color: kGreyText),
                    const SizedBox(width: 4),
                    Text(
                      item.isAvailable ? L.t('available') : L.t('unavailable'),
                      style: TextStyle(
                        color: item.isAvailable
                            ? const Color(0xFF16A34A)
                            : kGreyText,
                        fontSize: 11.5,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const Spacer(),
                    SizedBox(
                      height: 28,
                      child: Switch(
                        value: item.isAvailable,
                        onChanged: (v) => _toggle(item, v),
                      ),
                    ),
                  ],
                )
              else
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 10,
                    vertical: 5,
                  ),
                  decoration: BoxDecoration(
                    color: (item.isAvailable
                            ? const Color(0xFF16A34A)
                            : Colors.grey)
                        .withValues(alpha: 0.12),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    item.isAvailable ? L.t('available') : L.t('unavailable'),
                    style: TextStyle(
                      color: item.isAvailable
                          ? const Color(0xFF16A34A)
                          : Colors.grey,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
