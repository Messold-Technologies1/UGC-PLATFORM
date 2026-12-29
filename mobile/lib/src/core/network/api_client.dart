import 'dart:io';

import 'package:cookie_jar/cookie_jar.dart';
import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:dio/dio.dart';
import 'package:dio_cookie_manager/dio_cookie_manager.dart';
import 'package:path_provider/path_provider.dart';

import '../env.dart';
import 'api_exception.dart';
import 'auth_interceptor.dart';

/// The app's single HTTP client, wired to the existing NestJS API.
///
/// Session handling is cookie-based, matching the web client: the server sets
/// `accessToken` and `refreshToken` on login and reads them back on every
/// guarded route. [PersistCookieJar] writes them to the app's private
/// directory so a sign-in survives a restart.
class ApiClient {
  ApiClient._(this._dio, this._jar);

  final Dio _dio;

  /// Null on web. A browser owns its cookie store and will not hand `httpOnly`
  /// cookies to JavaScript, so there is nothing for a jar to hold -- the
  /// `withCredentials` flag below makes the browser attach them itself.
  final PersistCookieJar? _jar;

  Dio get raw => _dio;

  static Future<ApiClient> create({
    required Future<void> Function() onSessionExpired,
  }) async {
    // `path_provider` has no web implementation, so this must not run there.
    PersistCookieJar? jar;
    if (!kIsWeb) {
      final dir = await getApplicationDocumentsDirectory();
      jar = PersistCookieJar(
        // `ignoreExpires: false` means an expired refresh cookie is dropped on
        // load, so a user away for longer than JWT_REFRESH_EXPIRY lands on the
        // login screen instead of firing a doomed refresh.
        ignoreExpires: false,
        storage: FileStorage('${dir.path}/.gc_cookies/'),
      );
    }

    BaseOptions options() => BaseOptions(
      baseUrl: Env.apiBaseUrl,
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 30),
      sendTimeout: const Duration(seconds: 60),
      headers: {'Accept': 'application/json'},
      // Nest answers 204 with an empty body on logout, refresh and a few
      // others; without this Dio tries to JSON-decode nothing and throws.
      responseType: ResponseType.json,
    );

    // Shares the cookie jar, carries no AuthInterceptor: used for the refresh
    // call and for replaying a request, neither of which may recurse.
    final bare = Dio(options());
    if (jar != null) bare.interceptors.add(CookieManager(jar));

    final dio = Dio(options())
      ..interceptors.addAll([
        if (jar != null) CookieManager(jar),
        AuthInterceptor(
          refreshClient: () => bare,
          onSessionExpired: onSessionExpired,
        ),
        if (Env.logNetwork)
          LogInterceptor(requestBody: true, responseBody: true),
      ]);

    return ApiClient._(dio, jar);
  }

  /// Drops every stored cookie. Call after `POST /auth/logout`, and whenever a
  /// refresh fails, so no stale credential is replayed.
  ///
  /// A no-op on web, where the cookies are `httpOnly` and out of reach of this
  /// code. There the server clearing them on `POST /auth/logout` is the only
  /// thing that ends the session -- which is why [AuthController.signOut]
  /// calls the endpoint before it touches local state.
  Future<void> clearSession() async => _jar?.deleteAll();

  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => _send(
    () => _dio.get<T>(path, queryParameters: query, cancelToken: cancelToken),
  );

  Future<T> post<T>(
    String path, {
    Object? body,
    Map<String, dynamic>? query,
    CancelToken? cancelToken,
  }) => _send(
    () => _dio.post<T>(
      path,
      data: body,
      queryParameters: query,
      cancelToken: cancelToken,
    ),
  );

  Future<T> patch<T>(String path, {Object? body}) =>
      _send(() => _dio.patch<T>(path, data: body));

  Future<T> put<T>(String path, {Object? body}) =>
      _send(() => _dio.put<T>(path, data: body));

  Future<T> delete<T>(String path, {Object? body}) =>
      _send(() => _dio.delete<T>(path, data: body));

  /// Runs a request and normalises every failure into [ApiException], so no
  /// `DioException` -- and no raw `SocketException` -- escapes into the UI.
  Future<T> _send<T>(Future<Response<T>> Function() call) async {
    try {
      final res = await call();
      return res.data as T;
    } on DioException catch (e) {
      throw ApiException.fromDio(e);
    } on SocketException {
      throw ApiException(
        message: 'Could not reach GoCollab. Check your connection.',
        isNetworkFailure: true,
      );
    }
  }
}
