import 'package:flutter/widgets.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:gocollab_mobile/src/app.dart';
import 'package:gocollab_mobile/src/features/auth/application/auth_controller.dart';
import 'package:gocollab_mobile/src/features/auth/presentation/login_screen.dart';
import 'package:gocollab_mobile/src/features/auth/presentation/splash_screen.dart';
import 'package:gocollab_mobile/src/features/creators/application/browse_controller.dart';
import 'package:gocollab_mobile/src/features/shell/presentation/home_shell.dart';

import 'support/fake_auth.dart';

/// These cover the one piece of logic the whole app hangs off: which screen a
/// given auth state produces. They need no server and no platform channels --
/// [FakeAuthController] stands in for the real one, so nothing here touches
/// the cookie jar or `path_provider`.
void main() {
  Widget appWith(AuthState state) => ProviderScope(
    overrides: [
      authControllerProvider.overrideWith(() => FakeAuthController(state)),
      // The brand shell opens on Discover, which would otherwise reach
      // for the network as soon as it mounts.
      browseControllerProvider.overrideWith(FakeBrowseController.new),
    ],
    child: const GoCollabApp(),
  );

  testWidgets('shows the splash while the session is being restored', (
    tester,
  ) async {
    await tester.pumpWidget(appWith(const AuthUnknown()));
    await tester.pump();

    expect(find.byType(SplashScreen), findsOneWidget);
  });

  testWidgets('shows the login screen when signed out', (tester) async {
    await tester.pumpWidget(appWith(const AuthSignedOut()));
    await tester.pump();

    expect(find.byType(LoginScreen), findsOneWidget);
    expect(find.text('Sign in'), findsOneWidget);
  });

  testWidgets('surfaces the reason a session ended', (tester) async {
    await tester.pumpWidget(
      appWith(const AuthSignedOut(message: 'Your session expired.')),
    );
    await tester.pump();

    expect(find.text('Your session expired.'), findsOneWidget);
  });

  testWidgets('shows the app shell when signed in', (tester) async {
    await tester.pumpWidget(appWith(AuthSignedIn(brandUser)));
    await tester.pump();

    expect(find.byType(HomeShell), findsOneWidget);
  });

  // Separate tests, not one with two pumps: re-pumping the same
  // `ProviderScope` type updates the existing element rather than rebuilding
  // it, so the second set of overrides would not take effect.
  testWidgets('a brand gets the Discover tab', (tester) async {
    await tester.pumpWidget(appWith(AuthSignedIn(brandUser)));
    await tester.pump();

    expect(find.text('Discover'), findsOneWidget);
    expect(find.text('Studio'), findsNothing);
  });

  testWidgets('a creator gets the Studio tab', (tester) async {
    await tester.pumpWidget(appWith(AuthSignedIn(creatorUser)));
    await tester.pump();

    expect(find.text('Studio'), findsOneWidget);
    expect(find.text('Discover'), findsNothing);
  });
}
