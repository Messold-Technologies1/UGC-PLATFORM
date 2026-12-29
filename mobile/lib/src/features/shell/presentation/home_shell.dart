import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../theme/gc_colors.dart';
import '../../../theme/gc_spacing.dart';
import '../../../theme/gc_typography.dart';
import '../../auth/application/auth_controller.dart';
import '../../auth/domain/auth_user.dart';
import '../../creators/presentation/browse_screen.dart';

/// The signed-in frame. Which tabs appear depends on the workspace role --
/// the canvas has one set of boards for brands and another for creators.
class HomeShell extends ConsumerStatefulWidget {
  const HomeShell({super.key});

  @override
  ConsumerState<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends ConsumerState<HomeShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final state = ref.watch(authControllerProvider);
    final user = state is AuthSignedIn ? state.user : null;
    final isCreator = user?.role.isCreator ?? false;

    final tabs = isCreator ? _creatorTabs : _brandTabs;
    final index = _index.clamp(0, tabs.length - 1);

    return Scaffold(
      body: tabs[index].screen,
      bottomNavigationBar: NavigationBar(
        selectedIndex: index,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: [
          for (final t in tabs)
            NavigationDestination(
              icon: Icon(t.icon),
              selectedIcon: Icon(t.selectedIcon),
              label: t.label,
            ),
        ],
      ),
    );
  }

  static const _brandTabs = [
    _Tab('Discover', Icons.search_outlined, Icons.search, BrowseScreen()),
    _Tab(
      'Orders',
      Icons.receipt_long_outlined,
      Icons.receipt_long,
      _Placeholder('Orders', 'GET /orders/brand'),
    ),
    _Tab(
      'Messages',
      Icons.forum_outlined,
      Icons.forum,
      _Placeholder('Messages', 'GET /chats/brand'),
    ),
    _Tab('Account', Icons.person_outline, Icons.person, _AccountTab()),
  ];

  static const _creatorTabs = [
    _Tab(
      'Orders',
      Icons.receipt_long_outlined,
      Icons.receipt_long,
      _Placeholder('Orders', 'GET /orders/creator'),
    ),
    _Tab(
      'Studio',
      Icons.auto_awesome_outlined,
      Icons.auto_awesome,
      _Placeholder('Studio', 'GET /creators/profile/me'),
    ),
    _Tab(
      'Messages',
      Icons.forum_outlined,
      Icons.forum,
      _Placeholder('Messages', 'GET /chats/creator'),
    ),
    _Tab('Account', Icons.person_outline, Icons.person, _AccountTab()),
  ];
}

class _Tab {
  const _Tab(this.label, this.icon, this.selectedIcon, this.screen);

  final String label;
  final IconData icon;
  final IconData selectedIcon;
  final Widget screen;
}

/// Marks a screen from the design canvas that still needs building, and names
/// the endpoint it will read. Delete each one as its screen lands.
class _Placeholder extends StatelessWidget {
  const _Placeholder(this.title, this.endpoint);

  final String title;
  final String endpoint;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: Text(title)),
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(GcSpacing.xl),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.construction_outlined,
                size: 36,
                color: GcColors.mutedForeground,
              ),
              const SizedBox(height: GcSpacing.lg),
              Text('$title is not built yet', style: GcTypography.subheading),
              const SizedBox(height: GcSpacing.sm),
              Text(
                endpoint,
                style: GcTypography.caption.copyWith(
                  color: GcColors.mutedForeground,
                  fontFamily: 'monospace',
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AccountTab extends ConsumerWidget {
  const _AccountTab();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final state = ref.watch(authControllerProvider);
    final user = state is AuthSignedIn ? state.user : null;

    return Scaffold(
      appBar: AppBar(title: const Text('Account')),
      body: ListView(
        padding: const EdgeInsets.all(GcSpacing.lg),
        children: [
          if (user != null) ...[
            Text(user.displayName, style: GcTypography.heading),
            const SizedBox(height: GcSpacing.xs),
            Text(
              user.email,
              style: GcTypography.body.copyWith(
                color: GcColors.mutedForeground,
              ),
            ),
            const SizedBox(height: GcSpacing.sm),
            Align(
              alignment: Alignment.centerLeft,
              child: Chip(label: Text(_roleLabel(user.role))),
            ),
            const SizedBox(height: GcSpacing.xxl),
          ],
          OutlinedButton.icon(
            onPressed: () =>
                ref.read(authControllerProvider.notifier).signOut(),
            icon: const Icon(Icons.logout, size: 18),
            label: const Text('Log out'),
          ),
        ],
      ),
    );
  }

  static String _roleLabel(WorkspaceRole role) => switch (role) {
    WorkspaceRole.creator => 'Creator',
    WorkspaceRole.brand => 'Brand',
    WorkspaceRole.agency => 'Agency',
    WorkspaceRole.admin => 'Admin',
    WorkspaceRole.unknown => 'No role yet',
  };
}
