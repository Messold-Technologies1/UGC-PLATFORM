import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_client.dart';
import '../../../core/network/api_exception.dart';
import '../data/auth_api.dart';
import '../domain/auth_user.dart';

/// Where the session stands. The router reads this and nothing else.
sealed class AuthState {
  const AuthState();
}

/// Before the first `GET /auth/me` answers: the splash screen is showing.
class AuthUnknown extends AuthState {
  const AuthUnknown();
}

class AuthSignedOut extends AuthState {
  const AuthSignedOut({this.message});

  /// Set when the session ended on its own (a refresh was rejected), so the
  /// login screen can say why rather than appearing for no reason.
  final String? message;
}

class AuthSignedIn extends AuthState {
  const AuthSignedIn(this.user);
  final AuthUser user;
}

/// Holds the single [ApiClient]. Created once, lazily, and kept for the
/// process lifetime -- the cookie jar it owns is the session.
final apiClientProvider = FutureProvider<ApiClient>((ref) async {
  return ApiClient.create(
    onSessionExpired: () async {
      ref.read(authControllerProvider.notifier).onSessionExpired();
    },
  );
});

/// Async on purpose. [apiClientProvider] has to touch the filesystem to open
/// the cookie jar, so anything built on it must await rather than reach for
/// `requireValue` -- a screen that mounts during that gap would otherwise
/// throw on a cold start.
final authApiProvider = FutureProvider<AuthApi>((ref) async {
  return AuthApi(await ref.watch(apiClientProvider.future));
});

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);

/// Owns sign-in, sign-out and the restore-on-launch check.
class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() {
    // Kick off the restore without blocking the first frame; the splash
    // screen shows while [AuthUnknown] stands.
    Future.microtask(restore);
    return const AuthUnknown();
  }

  Future<AuthApi> get _api => ref.read(authApiProvider.future);

  /// Asks the server who we are using whatever cookies survived the restart.
  ///
  /// A 401 here is ordinary -- it just means no valid session -- so it lands
  /// on [AuthSignedOut] quietly. A network failure does the same rather than
  /// trapping the user on a splash screen they cannot leave.
  Future<void> restore() async {
    try {
      final api = await _api;
      state = AuthSignedIn(await api.me());
    } on ApiException {
      state = const AuthSignedOut();
    } catch (_) {
      // The client itself failed to build (no writable app directory, say).
      // Still land on the login screen: a splash with no exit is worse than
      // a sign-in that will fail with a readable message.
      state = const AuthSignedOut();
    }
  }

  Future<void> signIn({required String email, required String password}) async {
    final api = await _api;
    final user = await api.login(email: email, password: password);
    state = AuthSignedIn(user);
  }

  Future<void> register({
    required String email,
    required String password,
    String? name,
  }) async {
    final api = await _api;
    final user = await api.register(
      email: email,
      password: password,
      name: name,
    );
    state = AuthSignedIn(user);
  }

  Future<void> chooseRole(WorkspaceRole role) async {
    final api = await _api;
    state = AuthSignedIn(await api.chooseRole(role));
  }

  /// Signs out. The server call is best-effort: if it fails we still drop the
  /// local cookies, because a user who taps "log out" must end up logged out.
  Future<void> signOut() async {
    final client = await ref.read(apiClientProvider.future);
    try {
      await (await _api).logout();
    } on ApiException {
      // Ignored on purpose, see above.
    } finally {
      await client.clearSession();
      state = const AuthSignedOut();
    }
  }

  /// Called by [AuthInterceptor] when a refresh is rejected.
  Future<void> onSessionExpired() async {
    final client = await ref.read(apiClientProvider.future);
    await client.clearSession();
    state = const AuthSignedOut(
      message: 'Your session expired. Please sign in again.',
    );
  }
}
