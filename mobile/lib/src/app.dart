import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import 'features/auth/application/auth_controller.dart';
import 'features/auth/presentation/login_screen.dart';
import 'features/auth/presentation/splash_screen.dart';
import 'features/shell/presentation/home_shell.dart';
import 'theme/gc_theme.dart';

/// Root widget.
///
/// Routing is a plain switch on auth state rather than a `GoRouter` redirect:
/// with three top-level states there is nothing for a router to add, and this
/// cannot get out of step with the session. `go_router` is already a
/// dependency for when deep links and per-screen routes arrive.
class GoCollabApp extends ConsumerWidget {
  const GoCollabApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auth = ref.watch(authControllerProvider);

    return MaterialApp(
      title: 'GoCollab',
      debugShowCheckedModeBanner: false,
      theme: GcTheme.light,
      home: switch (auth) {
        AuthUnknown() => const SplashScreen(),
        AuthSignedOut() => const LoginScreen(),
        AuthSignedIn() => const HomeShell(),
      },
    );
  }
}
