import 'package:cached_network_image/cached_network_image.dart';
import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../theme/gc_colors.dart';
import '../../../theme/gc_spacing.dart';
import '../../../theme/gc_typography.dart';
import '../application/browse_controller.dart';
import '../domain/creator_summary.dart';

/// Creator discovery -- the `Main` board on the design canvas.
///
/// Talks to `GET /creators`, which works signed in or out.
class BrowseScreen extends ConsumerStatefulWidget {
  const BrowseScreen({super.key});

  @override
  ConsumerState<BrowseScreen> createState() => _BrowseScreenState();
}

class _BrowseScreenState extends ConsumerState<BrowseScreen> {
  final _scroll = ScrollController();

  @override
  void initState() {
    super.initState();
    _scroll.addListener(_onScroll);
  }

  @override
  void dispose() {
    _scroll
      ..removeListener(_onScroll)
      ..dispose();
    super.dispose();
  }

  /// Fetches the next page a screenful before the end, so the list rarely
  /// shows a spinner at the bottom.
  void _onScroll() {
    if (!_scroll.hasClients) return;
    final remaining =
        _scroll.position.maxScrollExtent - _scroll.position.pixels;
    if (remaining < MediaQuery.sizeOf(context).height) {
      ref.read(browseControllerProvider.notifier).loadMore();
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(browseControllerProvider);
    final controller = ref.read(browseControllerProvider.notifier);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Find creators'),
        actions: [
          IconButton(
            icon: const Icon(Icons.tune),
            tooltip: 'Filters',
            onPressed: () {},
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: controller.refresh,
        child: switch (state) {
          BrowseState(isLoading: true, creators: []) => const _Loading(),
          BrowseState(error: final e?, creators: []) => _Failed(
            message: e,
            onRetry: controller.refresh,
          ),
          BrowseState(isEmpty: true) => const _Empty(),
          _ => _CreatorList(state: state, scroll: _scroll),
        },
      ),
    );
  }
}

class _CreatorList extends StatelessWidget {
  const _CreatorList({required this.state, required this.scroll});

  final BrowseState state;
  final ScrollController scroll;

  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      controller: scroll,
      padding: const EdgeInsets.all(GcSpacing.lg),
      physics: const AlwaysScrollableScrollPhysics(),
      itemCount: state.creators.length + (state.isLoadingMore ? 1 : 0),
      separatorBuilder: (_, _) => const SizedBox(height: GcSpacing.md),
      itemBuilder: (context, i) {
        if (i >= state.creators.length) {
          return const Padding(
            padding: EdgeInsets.symmetric(vertical: GcSpacing.xl),
            child: Center(
              child: SizedBox.square(
                dimension: 20,
                child: CircularProgressIndicator(strokeWidth: 2),
              ),
            ),
          );
        }
        return _CreatorCard(creator: state.creators[i]);
      },
    );
  }
}

class _CreatorCard extends StatelessWidget {
  const _CreatorCard({required this.creator});

  final CreatorSummary creator;

  @override
  Widget build(BuildContext context) {
    final image = creator.cardImageUrl;

    return Card(
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: () {},
        child: Padding(
          padding: const EdgeInsets.all(GcSpacing.md),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: GcRadius.allMd,
                child: SizedBox(
                  width: 76,
                  height: 76,
                  child: image == null
                      ? const ColoredBox(
                          color: GcColors.muted,
                          child: Icon(
                            Icons.person_outline,
                            color: GcColors.mutedForeground,
                          ),
                        )
                      : CachedNetworkImage(
                          imageUrl: image,
                          fit: BoxFit.cover,
                          placeholder: (_, _) =>
                              const ColoredBox(color: GcColors.skeletonColor),
                          errorWidget: (_, _, _) => const ColoredBox(
                            color: GcColors.muted,
                            child: Icon(
                              Icons.person_outline,
                              color: GcColors.mutedForeground,
                            ),
                          ),
                        ),
                ),
              ),
              const SizedBox(width: GcSpacing.md),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            creator.publicName ?? 'Creator',
                            style: GcTypography.subheading,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ),
                        if (creator.rating != null) ...[
                          const Icon(
                            Icons.star_rounded,
                            size: 16,
                            color: GcColors.gcTintAmberInk,
                          ),
                          const SizedBox(width: 2),
                          Text(
                            creator.rating!.toStringAsFixed(1),
                            style: GcTypography.caption,
                          ),
                        ],
                      ],
                    ),
                    const SizedBox(height: 2),
                    Text(
                      [
                        if (creator.location.isNotEmpty) creator.location,
                        if (creator.age != null) '${creator.age}',
                      ].join(' · '),
                      style: GcTypography.caption.copyWith(
                        color: GcColors.mutedForeground,
                      ),
                    ),
                    if (creator.bio != null && creator.bio!.isNotEmpty) ...[
                      const SizedBox(height: GcSpacing.sm),
                      Text(
                        creator.bio!,
                        style: GcTypography.body.copyWith(
                          color: GcColors.gcInkMuted,
                        ),
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ],
                    if (creator.firstOrderFreeEligible) ...[
                      const SizedBox(height: GcSpacing.sm),
                      const _Badge(
                        label: 'First order free',
                        background: GcColors.gcTintMint,
                        foreground: GcColors.gcTintMintInk,
                      ),
                    ],
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _Badge extends StatelessWidget {
  const _Badge({
    required this.label,
    required this.background,
    required this.foreground,
  });

  final String label;
  final Color background;
  final Color foreground;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: GcSpacing.sm,
        vertical: 3,
      ),
      decoration: BoxDecoration(
        color: background,
        borderRadius: GcRadius.allPill,
      ),
      child: Text(
        label,
        style: GcTypography.caption.copyWith(color: foreground),
      ),
    );
  }
}

class _Loading extends StatelessWidget {
  const _Loading();

  @override
  Widget build(BuildContext context) {
    // Skeleton rows rather than a bare spinner: the list keeps its shape, so
    // nothing jumps when the real cards arrive.
    return ListView.separated(
      padding: const EdgeInsets.all(GcSpacing.lg),
      itemCount: 6,
      separatorBuilder: (_, _) => const SizedBox(height: GcSpacing.md),
      itemBuilder: (_, _) => Container(
        height: 104,
        decoration: BoxDecoration(
          color: GcColors.skeletonColor,
          borderRadius: GcRadius.allLg,
        ),
      ),
    );
  }
}

class _Failed extends StatelessWidget {
  const _Failed({required this.message, required this.onRetry});

  final String message;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(GcSpacing.xl),
      children: [
        const SizedBox(height: GcSpacing.xxxl),
        const Icon(
          Icons.cloud_off_outlined,
          size: 40,
          color: GcColors.mutedForeground,
        ),
        const SizedBox(height: GcSpacing.lg),
        Text(message, textAlign: TextAlign.center, style: GcTypography.body),
        const SizedBox(height: GcSpacing.xl),
        Center(
          child: OutlinedButton(
            onPressed: onRetry,
            child: const Text('Try again'),
          ),
        ),
      ],
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty();

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(GcSpacing.xl),
      children: [
        const SizedBox(height: GcSpacing.xxxl),
        const Icon(Icons.search_off, size: 40, color: GcColors.mutedForeground),
        const SizedBox(height: GcSpacing.lg),
        Text(
          'No creators match these filters yet.',
          textAlign: TextAlign.center,
          style: GcTypography.body.copyWith(color: GcColors.mutedForeground),
        ),
      ],
    );
  }
}
