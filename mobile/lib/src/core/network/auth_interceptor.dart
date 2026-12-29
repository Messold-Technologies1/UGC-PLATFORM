import 'dart:async';

import 'package:dio/dio.dart';

/// Refreshes the session once when a request comes back 401, then replays it.
///
/// Why this works without any server change: `JwtAuthGuard.extractToken` reads
/// the `accessToken` cookie first and only falls back to an
/// `Authorization: Bearer` header, and `POST /auth/refresh` reads the refresh
/// token from the cookie alone. A persistent cookie jar therefore satisfies
/// every guarded route exactly as the web client does. `httpOnly` and
/// `SameSite` are browser rules; a native HTTP client is not bound by them.
///
/// Concurrency matters here. A screen that fires four requests at once on a
/// stale token would otherwise start four refreshes, and the server rotates
/// the refresh token on each call -- three of them would race and lose,
/// signing the user out. [_refreshing] collapses them into one.
class AuthInterceptor extends QueuedInterceptor {
  AuthInterceptor({
    required this.refreshClient,
    required this.onSessionExpired,
  });

  /// A Dio sharing the cookie jar but *not* this interceptor, so the refresh
  /// call itself can never recurse into another refresh.
  final Dio Function() refreshClient;

  /// Called when the refresh is rejected: the session is genuinely over.
  final Future<void> Function() onSessionExpired;

  Future<bool>? _refreshing;

  /// Routes that must not trigger a refresh. A 401 from `/auth/login` means
  /// "wrong password", not "expired session"; retrying it is pointless and
  /// would burn the login throttle (5 per minute).
  static const _noRefresh = {
    '/auth/login',
    '/auth/register',
    '/auth/refresh',
    '/auth/logout',
    '/auth/forgot-password',
    '/auth/reset-password',
  };

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final response = err.response;
    final request = err.requestOptions;

    final isAuthFailure = response?.statusCode == 401;
    final isExempt = _noRefresh.any((p) => request.path.endsWith(p));
    final alreadyRetried = request.extra['gc_retried'] == true;

    if (!isAuthFailure || isExempt || alreadyRetried) {
      return handler.next(err);
    }

    final refreshed = await (_refreshing ??= _refresh());

    if (!refreshed) return handler.next(err);

    try {
      // Replay the original request. The cookie jar has already stored the
      // rotated tokens, so this goes out authenticated.
      final retried = await refreshClient().fetch<dynamic>(
        request..extra['gc_retried'] = true,
      );
      return handler.resolve(retried);
    } on DioException catch (e) {
      return handler.next(e);
    }
  }

  Future<bool> _refresh() async {
    try {
      await refreshClient().post<void>('/auth/refresh');
      return true;
    } on DioException {
      await onSessionExpired();
      return false;
    } finally {
      // Cleared only after the in-flight callers have read the result, so the
      // next 401 starts a fresh attempt rather than reusing a stale future.
      scheduleMicrotask(() => _refreshing = null);
    }
  }
}
