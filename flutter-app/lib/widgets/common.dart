import 'dart:math' as math;

import 'dart:convert';

import 'package:flutter/material.dart';

import '../api.dart';
import '../i18n.dart';
import '../models.dart';
import '../prefs.dart';
import '../sounds.dart';
import '../theme.dart';

/// Staggered fade + slide-up entrance, like the reel's card reveals.
class FadeSlideIn extends StatefulWidget {
  final Widget child;
  final int index;
  const FadeSlideIn({super.key, required this.child, this.index = 0});
  @override
  State<FadeSlideIn> createState() => _FadeSlideInState();
}

class _FadeSlideInState extends State<FadeSlideIn>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 450),
  );
  late final Animation<double> _a = CurvedAnimation(
    parent: _c,
    curve: Curves.easeOutCubic,
  );

  @override
  void initState() {
    super.initState();
    Future.delayed(Duration(milliseconds: 40 + widget.index * 55), () {
      if (mounted) _c.forward();
    });
  }

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: _a,
        child: SlideTransition(
          position: Tween<Offset>(
            begin: const Offset(0, 0.06),
            end: Offset.zero,
          ).animate(_a),
          child: widget.child,
        ),
      );
}

/// Press-down scale feedback for buttons / cards.
class PressScale extends StatefulWidget {
  final Widget child;
  final VoidCallback? onTap;
  const PressScale({super.key, required this.child, this.onTap});
  @override
  State<PressScale> createState() => _PressScaleState();
}

class _PressScaleState extends State<PressScale> {
  bool _down = false;
  @override
  Widget build(BuildContext context) => GestureDetector(
        onTap: widget.onTap,
        onTapDown: (_) => setState(() => _down = true),
        onTapUp: (_) => setState(() => _down = false),
        onTapCancel: () => setState(() => _down = false),
        child: AnimatedScale(
          scale: _down ? 0.96 : 1,
          duration: const Duration(milliseconds: 140),
          curve: Curves.easeOutCubic,
          child: widget.child,
        ),
      );
}

/// "Good food, made fresh" — black bold + light grey, one line.
class TwoToneHeadline extends StatelessWidget {
  final String black;
  final String grey;
  final double size;
  const TwoToneHeadline({
    super.key,
    required this.black,
    required this.grey,
    this.size = 27,
  });
  @override
  Widget build(BuildContext context) => RichText(
        text: TextSpan(
          style: TextStyle(
            fontSize: size,
            fontWeight: FontWeight.w800,
            letterSpacing: -0.6,
            height: 1.12,
            color: kInk,
          ),
          children: [
            TextSpan(text: black),
            TextSpan(
              text: grey,
              style: const TextStyle(color: Color(0xFFB9B2A4)),
            ),
          ],
        ),
      );
}

/// Greeting header like the reel: avatar, name + subtitle, icon actions.
class GreetingHeader extends StatelessWidget {
  final String title;
  final String subtitle;
  final List<Widget> actions;
  const GreetingHeader({
    super.key,
    required this.title,
    required this.subtitle,
    this.actions = const [],
  });
  @override
  Widget build(BuildContext context) => Row(
        children: [
          const LogoMark(size: 46),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontSize: 17,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.3,
                  ),
                ),
                Text(
                  subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: kGreyText, fontSize: 12.5),
                ),
              ],
            ),
          ),
          ...actions,
        ],
      );
}

/// White circular icon button with optional black badge (reel style).
class CircleIconButton extends StatelessWidget {
  final IconData icon;
  final VoidCallback? onTap;
  final int badge;
  final bool dark;
  const CircleIconButton({
    super.key,
    required this.icon,
    this.onTap,
    this.badge = 0,
    this.dark = false,
  });
  @override
  Widget build(BuildContext context) => PressScale(
        onTap: onTap,
        child: Stack(
          clipBehavior: Clip.none,
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: dark ? kAccent : kCard,
                shape: BoxShape.circle,
                border: dark ? null : Border.all(color: kCardBorder),
              ),
              child: Icon(icon, size: 20, color: dark ? kOnAccent : kInk),
            ),
            if (badge > 0)
              Positioned(
                top: -3,
                right: -3,
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 5, vertical: 1),
                  decoration: BoxDecoration(
                    color: kAccent,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: kCream, width: 1.5),
                  ),
                  child: Text(
                    '$badge',
                    style: TextStyle(
                      color: kOnAccent,
                      fontSize: 12,
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                ),
              ),
          ],
        ),
      );
}

/// Animated number counter (dashboard stats / money).
class AnimatedCount extends StatelessWidget {
  final int value;
  final String Function(int) format;
  final TextStyle style;
  const AnimatedCount({
    super.key,
    required this.value,
    required this.format,
    required this.style,
  });
  @override
  Widget build(BuildContext context) => TweenAnimationBuilder<double>(
        tween: Tween<double>(begin: 0, end: value.toDouble()),
        duration: const Duration(milliseconds: 700),
        curve: Curves.easeOutCubic,
        builder: (_, v, __) => Text(format(v.round()), style: style),
      );
}

class AnimatedMoney extends StatelessWidget {
  final int paise;
  final TextStyle style;
  const AnimatedMoney({super.key, required this.paise, required this.style});
  @override
  Widget build(BuildContext context) =>
      AnimatedCount(value: paise, format: rupees, style: style);
}

/// Pulsing dot for new orders.
class PulseDot extends StatefulWidget {
  final Color color;
  const PulseDot({super.key, this.color = const Color(0xFFDC2626)});
  @override
  State<PulseDot> createState() => _PulseDotState();
}

class _PulseDotState extends State<PulseDot>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 800),
  )..repeat(reverse: true);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: Tween<double>(begin: 0.35, end: 1).animate(_c),
        child: Container(
          width: 9,
          height: 9,
          decoration:
              BoxDecoration(color: widget.color, shape: BoxShape.circle),
        ),
      );
}

/// Skeleton loading cards (soft pulse) instead of a plain spinner.
class LoadingCards extends StatefulWidget {
  const LoadingCards({super.key});
  @override
  State<LoadingCards> createState() => _LoadingCardsState();
}

class _LoadingCardsState extends State<LoadingCards>
    with SingleTickerProviderStateMixin {
  late final AnimationController _c = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  )..repeat(reverse: true);
  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
        opacity: Tween<double>(begin: 0.45, end: 1).animate(_c),
        child: ListView(
          padding: const EdgeInsets.fromLTRB(18, 18, 18, 24),
          children: [
            for (var i = 0; i < 4; i++) ...[
              Container(
                height: i == 0 ? 120 : 92,
                decoration: BoxDecoration(
                  color: kCard,
                  borderRadius: BorderRadius.circular(24),
                  border: Border.all(color: kCardBorder),
                ),
              ),
              const SizedBox(height: 14),
            ],
          ],
        ),
      );
}

/// Reel-style success moment: food packs into a box, check pops,
/// confetti dots burst, then auto-dismisses.
Future<void> showSuccessBox(
  BuildContext context, {
  required String title,
  String subtitle = '',
}) async {
  var popped = false;
  Sounds.play(AppSound.ding);
  Sounds.buzz();
  final future = showDialog<void>(
    context: context,
    barrierColor: Colors.black.withValues(alpha: 0.35),
    builder: (ctx) => Dialog(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(24, 30, 24, 26),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            SizedBox(
              width: 130,
              height: 110,
              child: Stack(
                alignment: Alignment.center,
                children: [
                  for (var i = 0; i < 10; i++) _ConfettiDot(index: i),
                  TweenAnimationBuilder<double>(
                    tween: Tween<double>(begin: 0.4, end: 1),
                    duration: const Duration(milliseconds: 550),
                    curve: Curves.elasticOut,
                    builder: (_, s, child) =>
                        Transform.scale(scale: s, child: child),
                    child: Container(
                      width: 82,
                      height: 82,
                      decoration: BoxDecoration(
                        color: kSoft,
                        borderRadius: BorderRadius.circular(26),
                      ),
                      child: Icon(
                        Icons.shopping_bag_rounded,
                        size: 44,
                        color: kInk,
                      ),
                    ),
                  ),
                  Positioned(
                    right: 14,
                    bottom: 4,
                    child: TweenAnimationBuilder<double>(
                      tween: Tween<double>(begin: 0, end: 1),
                      duration: const Duration(milliseconds: 500),
                      curve: Curves.elasticOut,
                      builder: (_, s, child) =>
                          Transform.scale(scale: s, child: child),
                      child: Container(
                        width: 34,
                        height: 34,
                        decoration: const BoxDecoration(
                          color: Color(0xFF16A34A),
                          shape: BoxShape.circle,
                        ),
                        child: const Icon(
                          Icons.check_rounded,
                          color: Colors.white,
                          size: 20,
                        ),
                      ),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 14),
            Text(
              title,
              textAlign: TextAlign.center,
              style: const TextStyle(fontSize: 19, fontWeight: FontWeight.w800),
            ),
            if (subtitle.isNotEmpty) ...[
              const SizedBox(height: 5),
              Text(
                subtitle,
                textAlign: TextAlign.center,
                style: TextStyle(color: kGreyText, fontSize: 13),
              ),
            ],
          ],
        ),
      ),
    ),
  );
  Future.delayed(const Duration(milliseconds: 1500), () {
    if (!popped && context.mounted) Navigator.of(context).pop();
  });
  await future;
  popped = true;
}

class _ConfettiDot extends StatelessWidget {
  final int index;
  const _ConfettiDot({required this.index});
  @override
  Widget build(BuildContext context) {
    const colors = [
      Color(0xFFF59E0B),
      Color(0xFF16A34A),
      Color(0xFFE5484D),
      Color(0xFF2563EB),
      Color(0xFFF97316),
    ];
    final angle = index * (math.pi * 2 / 10);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: 0, end: 1),
      duration: const Duration(milliseconds: 650),
      curve: Curves.easeOutCubic,
      builder: (_, t, __) => Transform.translate(
        offset: Offset(math.cos(angle) * 52 * t, math.sin(angle) * 42 * t),
        child: Opacity(
          opacity: (1 - t).clamp(0, 1),
          child: Container(
            width: 7,
            height: 7,
            decoration: BoxDecoration(
              color: colors[index % colors.length],
              shape: BoxShape.circle,
            ),
          ),
        ),
      ),
    );
  }
}

/// Food visual: big icon on a cream disc, like the reel's centred dish photo.
IconData foodIconFor(String name, String category) {
  final s = '${name.toLowerCase()} ${category.toLowerCase()}';
  if (s.contains('pizza')) return Icons.local_pizza_rounded;
  if (s.contains('burger')) return Icons.lunch_dining_rounded;
  if (s.contains('biryani') || s.contains('rice')) {
    return Icons.rice_bowl_rounded;
  }
  if (s.contains('noodle') || s.contains('chow') || s.contains('ramen')) {
    return Icons.ramen_dining_rounded;
  }
  if (s.contains('drink') ||
      s.contains('cola') ||
      s.contains('soda') ||
      s.contains('juice') ||
      s.contains('shake')) {
    return Icons.local_drink_rounded;
  }
  if (s.contains('coffee') || s.contains('tea') || s.contains('chai')) {
    return Icons.local_cafe_rounded;
  }
  if (s.contains('cake') ||
      s.contains('dessert') ||
      s.contains('sweet') ||
      s.contains('ice')) {
    return Icons.cake_rounded;
  }
  if (s.contains('chicken') ||
      s.contains('grill') ||
      s.contains('tandoor') ||
      s.contains('kebab')) {
    return Icons.set_meal_rounded;
  }
  if (s.contains('naan') ||
      s.contains('roti') ||
      s.contains('bread') ||
      s.contains('wrap') ||
      s.contains('roll')) {
    return Icons.bakery_dining_rounded;
  }
  if (s.contains('soup')) return Icons.soup_kitchen_rounded;
  if (s.contains('salad')) return Icons.eco_rounded;
  if (s.contains('breakfast') || s.contains('egg')) {
    return Icons.egg_alt_rounded;
  }
  return Icons.restaurant_rounded;
}

class FoodVisual extends StatelessWidget {
  final String name;
  final String category;
  final double size;
  const FoodVisual({
    super.key,
    required this.name,
    required this.category,
    this.size = 86,
  });
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(color: kSoft, shape: BoxShape.circle),
        child:
            Icon(foodIconFor(name, category), size: size * 0.52, color: kInk),
      );
}

/// Menu photo (https URL or small data:image URL from backend imageUrl),
/// falling back to the cream-disc FoodVisual when missing or broken.
class MenuPhoto extends StatelessWidget {
  final String? imageUrl;
  final String name;
  final String category;
  final double size;
  const MenuPhoto({
    super.key,
    required this.imageUrl,
    required this.name,
    required this.category,
    this.size = 84,
  });

  @override
  Widget build(BuildContext context) {
    final fallback = FoodVisual(name: name, category: category, size: size);
    final url = imageUrl?.trim() ?? '';
    if (url.isEmpty) return fallback;
    Widget img;
    if (url.startsWith('data:image')) {
      try {
        final bytes = base64Decode(url.substring(url.indexOf(',') + 1));
        img = Image.memory(
          bytes,
          fit: BoxFit.cover,
          errorBuilder: (_, __, ___) => fallback,
        );
      } catch (_) {
        return fallback;
      }
    } else if (url.startsWith('http://') ||
        url.startsWith('https://') ||
        // Server-relative photo path (e.g. /img/…): resolve on API origin.
        // .svg has no raster decoder here, so it keeps the icon fallback.
        (url.startsWith('/') && !url.toLowerCase().endsWith('.svg'))) {
      img = Image.network(
        url.startsWith('/') ? '${Api.instance.baseUrl}$url' : url,
        fit: BoxFit.cover,
        loadingBuilder: (_, child, progress) =>
            progress == null ? child : fallback,
        errorBuilder: (_, __, ___) => fallback,
      );
    } else {
      return fallback;
    }
    return ClipOval(
      child: SizedBox(width: size, height: size, child: img),
    );
  }
}

class VegDot extends StatelessWidget {
  final bool isVeg;
  const VegDot({super.key, required this.isVeg});
  @override
  Widget build(BuildContext context) {
    final c = isVeg ? const Color(0xFF16A34A) : const Color(0xFFDC2626);
    return Container(
      width: 16,
      height: 16,
      decoration: BoxDecoration(
        border: Border.all(color: c, width: 1.6),
        borderRadius: BorderRadius.circular(4),
        color: kCard,
      ),
      child: Center(
        child: Container(
          width: 7,
          height: 7,
          decoration: BoxDecoration(color: c, shape: BoxShape.circle),
        ),
      ),
    );
  }
}

class StatusChip extends StatelessWidget {
  final String status;
  const StatusChip({super.key, required this.status});
  @override
  Widget build(BuildContext context) {
    final c = statusColor(status);
    return AnimatedContainer(
      duration: const Duration(milliseconds: 300),
      curve: Curves.easeOutCubic,
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: c.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (status == 'placed')
            PulseDot(color: c)
          else
            Container(
              width: 7,
              height: 7,
              decoration: BoxDecoration(color: c, shape: BoxShape.circle),
            ),
          const SizedBox(width: 6),
          Text(
            statusLabel(status),
            style: TextStyle(
              color: c,
              fontWeight: FontWeight.w700,
              fontSize: 12,
            ),
          ),
        ],
      ),
    );
  }
}

class EmptyState extends StatelessWidget {
  final IconData icon;
  final String title, subtitle;
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
  });
  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: FadeSlideIn(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  width: 92,
                  height: 92,
                  decoration: BoxDecoration(
                    color: kCard,
                    shape: BoxShape.circle,
                  ),
                  child: Icon(icon, size: 42, color: kInk),
                ),
                const SizedBox(height: 16),
                Text(
                  title,
                  style: const TextStyle(
                      fontSize: 18, fontWeight: FontWeight.w800),
                  textAlign: TextAlign.center,
                ),
                const SizedBox(height: 6),
                Text(
                  subtitle,
                  style: TextStyle(color: kGreyText),
                  textAlign: TextAlign.center,
                ),
              ],
            ),
          ),
        ),
      );
}

class ErrorState extends StatelessWidget {
  final String message;
  final VoidCallback onRetry;
  const ErrorState({super.key, required this.message, required this.onRetry});
  @override
  Widget build(BuildContext context) => Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 92,
                height: 92,
                decoration: BoxDecoration(
                  color: kCard,
                  shape: BoxShape.circle,
                ),
                child: Icon(Icons.cloud_off_rounded, size: 42, color: kInk),
              ),
              const SizedBox(height: 14),
              Text(
                message,
                textAlign: TextAlign.center,
                style: const TextStyle(color: Color(0xFF55524B)),
              ),
              const SizedBox(height: 16),
              PressScale(
                child: FilledButton.icon(
                  onPressed: onRetry,
                  icon: const Icon(Icons.refresh),
                  label: Text(L.t('retry')),
                ),
              ),
            ],
          ),
        ),
      );
}

class OfflineBanner extends StatelessWidget {
  const OfflineBanner({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<bool>(
        valueListenable: Api.instance.online,
        builder: (_, online, __) => AnimatedSize(
          duration: const Duration(milliseconds: 300),
          curve: Curves.easeOutCubic,
          child: online
              ? const SizedBox.shrink()
              : Container(
                  width: double.infinity,
                  margin: const EdgeInsets.fromLTRB(18, 8, 18, 0),
                  padding:
                      const EdgeInsets.symmetric(vertical: 9, horizontal: 16),
                  decoration: BoxDecoration(
                    color: const Color(0xFFDC2626),
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    L.t('offline'),
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                    textAlign: TextAlign.center,
                  ),
                ),
        ),
      );
}

void showSnack(BuildContext context, String msg, {bool error = false}) {
  ScaffoldMessenger.of(context).showSnackBar(
    SnackBar(
      content: Text(msg,
          style: TextStyle(
              color: error ? Colors.white : kOnAccent,
              fontWeight: FontWeight.w600)),
      backgroundColor: error ? const Color(0xFFDC2626) : kAccent,
      behavior: SnackBarBehavior.floating,
      margin: const EdgeInsets.fromLTRB(18, 0, 18, 96),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(999)),
    ),
  );
}

/// Black rounded-square logo with plate ring (reel's black tile language).
class LogoMark extends StatelessWidget {
  final double size;
  const LogoMark({super.key, this.size = 84});
  @override
  Widget build(BuildContext context) => Container(
        width: size,
        height: size,
        decoration: BoxDecoration(
          color: kAccent,
          borderRadius: BorderRadius.circular(size * 0.32),
        ),
        child: Stack(
          alignment: Alignment.center,
          children: [
            Container(
              width: size * 0.68,
              height: size * 0.68,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: kOnAccent.withValues(alpha: 0.9),
                  width: size * 0.045,
                ),
              ),
            ),
            Text(
              'T',
              style: TextStyle(
                color: kOnAccent,
                fontSize: size * 0.42,
                fontWeight: FontWeight.w900,
              ),
            ),
          ],
        ),
      );
}

/// Cancel-order reason sheet: same 5 reasons as web, Other needs text.
/// Returns the reason string to send to the server, or null if dismissed.
/// Reason text sent is the Hinglish canonical wording (matches web records)
/// except Other, which sends the typed text.
Future<String?> showCancelReasonSheet(BuildContext context) {
  const canonical = [
    'Customer ne mana kiya',
    'Item out of stock hai',
    'Galat order ban gaya',
    'Zyada time lag raha tha',
    'Other',
  ];
  const keys = ['cr1', 'cr2', 'cr3', 'cr4', 'cr5'];
  int? picked;
  final other = TextEditingController();
  return showModalBottomSheet<String>(
    context: context,
    isScrollControlled: true,
    builder: (ctx) => StatefulBuilder(
      builder: (ctx, setSheet) {
        final valid =
            picked != null && (picked != 4 || other.text.trim().length >= 3);
        return Padding(
          padding: EdgeInsets.fromLTRB(
            22,
            14,
            22,
            MediaQuery.of(ctx).viewInsets.bottom + 24,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Center(
                child: Container(
                  width: 44,
                  height: 5,
                  decoration: BoxDecoration(
                    color: kCardBorder,
                    borderRadius: BorderRadius.circular(999),
                  ),
                ),
              ),
              const SizedBox(height: 16),
              Text(
                L.t('cancelOrderTitle'),
                style:
                    const TextStyle(fontSize: 20, fontWeight: FontWeight.w900),
              ),
              const SizedBox(height: 6),
              Text(
                L.t('cancelReasonAsk'),
                style: TextStyle(color: kGreyText, fontSize: 13),
              ),
              const SizedBox(height: 14),
              for (var i = 0; i < keys.length; i++)
                Padding(
                  padding: const EdgeInsets.only(bottom: 9),
                  child: PressScale(
                    onTap: () => setSheet(() => picked = i),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 240),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 16,
                        vertical: 14,
                      ),
                      decoration: BoxDecoration(
                        color: picked == i ? kAccent : kSoft,
                        borderRadius: BorderRadius.circular(999),
                      ),
                      child: Row(
                        children: [
                          Icon(
                            picked == i
                                ? Icons.radio_button_checked_rounded
                                : Icons.radio_button_unchecked_rounded,
                            size: 19,
                            color: picked == i ? kOnAccent : kGreyText,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              L.t(keys[i]),
                              style: TextStyle(
                                color: picked == i ? kOnAccent : kInk,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              const SizedBox(height: 4),
              TextField(
                controller: other,
                maxLength: 160,
                onChanged: (_) => setSheet(() {}),
                decoration: InputDecoration(
                  hintText: picked == 4
                      ? L.t('cancelOtherHint')
                      : L.t('cancelOtherLabel'),
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton(
                      onPressed: () => Navigator.pop(ctx),
                      child: Text(L.t('back')),
                    ),
                  ),
                  const SizedBox(width: 12),
                  Expanded(
                    flex: 2,
                    child: FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: const Color(0xFFDC2626),
                      ),
                      onPressed: valid
                          ? () {
                              final extra = other.text.trim();
                              final reason = picked == 4
                                  ? extra
                                  : (extra.isEmpty
                                      ? canonical[picked!]
                                      : '${canonical[picked!]} — $extra');
                              Navigator.pop(ctx, reason);
                            }
                          : null,
                      child: Text(L.t('cancelConfirm')),
                    ),
                  ),
                ],
              ),
            ],
          ),
        );
      },
    ),
  );
}

/// EN / हिंदी / Hinglish selector pills. Default English.
class LanguageSelector extends StatelessWidget {
  const LanguageSelector({super.key});
  @override
  Widget build(BuildContext context) => ValueListenableBuilder<AppLang>(
        valueListenable: L.lang,
        builder: (_, current, __) => Row(
          children: [
            for (final (lang, label) in [
              (AppLang.en, 'English'),
              (AppLang.hi, 'हिंदी'),
              (AppLang.hinglish, 'Hinglish'),
            ]) ...[
              Expanded(
                child: PressScale(
                  onTap: () => L.set(lang),
                  child: AnimatedContainer(
                    duration: const Duration(milliseconds: 260),
                    padding: const EdgeInsets.symmetric(vertical: 13),
                    decoration: BoxDecoration(
                      color: current == lang ? kAccent : kSoft,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      label,
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: current == lang ? kOnAccent : kInk,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ),
              ),
              if (lang != AppLang.hinglish) const SizedBox(width: 10),
            ],
          ],
        ),
      );
}

/// Restaurant open/closed strip; admin gets the toggle inline.
class OpenStatusBanner extends StatelessWidget {
  final VoidCallback? onChanged;
  const OpenStatusBanner({super.key, this.onChanged});
  @override
  Widget build(BuildContext context) {
    final api = Api.instance;
    final open = api.isOpen;
    final isAdmin = api.staff?.isAdmin ?? false;
    return Container(
      padding: const EdgeInsets.fromLTRB(16, 12, 12, 12),
      decoration: BoxDecoration(
        color: open
            ? (AppPrefs.instance.dark
                ? const Color(0xFF17301F)
                : const Color(0xFFE7F6EC))
            : (AppPrefs.instance.dark
                ? const Color(0xFF3A1D1D)
                : const Color(0xFFFDECEC)),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color: open
              ? (AppPrefs.instance.dark
                  ? const Color(0xFF265C38)
                  : const Color(0xFFBFE6CC))
              : (AppPrefs.instance.dark
                  ? const Color(0xFF6E2B2B)
                  : const Color(0xFFF5C6C6)),
        ),
      ),
      child: Row(
        children: [
          Icon(
            open ? Icons.storefront_rounded : Icons.storefront_outlined,
            color: open ? const Color(0xFF16A34A) : const Color(0xFFDC2626),
          ),
          const SizedBox(width: 11),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  open ? L.t('restOpen') : L.t('restClosed'),
                  style: const TextStyle(fontWeight: FontWeight.w900),
                ),
                Text(
                  !open
                      ? L.t('restClosedSub')
                      : (api.openingHoursNote ?? L.t('openCloseToggleSub')),
                  style: TextStyle(color: kGreyText, fontSize: 12),
                ),
              ],
            ),
          ),
          if (isAdmin)
            Switch(
              value: open,
              onChanged: (v) async {
                try {
                  await api.setOpenStatus(open: v);
                  onChanged?.call();
                } catch (e) {
                  if (context.mounted) {
                    showSnack(context, e.toString(), error: true);
                  }
                }
              },
            ),
        ],
      ),
    );
  }
}

/// Subscription due warning (admin only, warning-only per server design).
class SubscriptionBanner extends StatelessWidget {
  const SubscriptionBanner({super.key});
  @override
  Widget build(BuildContext context) {
    final sub = Api.instance.subscription;
    if (sub == null || sub['warning'] != true) return const SizedBox.shrink();
    final text = sub['warningText'] as String? ?? '';
    if (text.isEmpty) return const SizedBox.shrink();
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 13),
      decoration: BoxDecoration(
        color: AppPrefs.instance.dark
            ? const Color(0xFF3A2E14)
            : const Color(0xFFFFF4E0),
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color: AppPrefs.instance.dark
              ? const Color(0xFF6E5518)
              : const Color(0xFFF3D9A4),
        ),
      ),
      child: Row(
        children: [
          const Icon(Icons.schedule_rounded, color: Color(0xFFB45309)),
          const SizedBox(width: 11),
          Expanded(
            child: Text(
              '${L.t('subscription')}: $text',
              style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
