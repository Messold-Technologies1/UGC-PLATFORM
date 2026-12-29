import '../../../core/network/api_client.dart';
import '../domain/auth_user.dart';

/// Typed wrapper over the `/auth` controller.
///
/// Every endpoint here already exists and is used by the web client -- see
/// `server/src/auth/auth.controller.ts`. Tokens are never read or written by
/// hand: the server sets them as cookies and [ApiClient]'s jar persists them.
class AuthApi {
  const AuthApi(this._client);

  final ApiClient _client;

  /// `POST /auth/login` -- 200 with `{ user }`, tokens in Set-Cookie.
  /// Throttled server-side to 5 attempts a minute per IP.
  Future<AuthUser> login({
    required String email,
    required String password,
  }) async {
    final res = await _client.post<Map<String, dynamic>>(
      '/auth/login',
      body: {'email': email, 'password': password},
    );
    return AuthUser.fromJson(res['user'] as Map<String, dynamic>);
  }

  /// `POST /auth/register` -- creates a role-less account; the caller then
  /// sends the user to the role picker.
  ///
  /// `name` is omitted rather than sent null when blank: the server's
  /// ValidationPipe runs with `forbidNonWhitelisted`, so shape matters.
  Future<AuthUser> register({
    required String email,
    required String password,
    String? name,
  }) async {
    final res = await _client.post<Map<String, dynamic>>(
      '/auth/register',
      body: {
        'email': email,
        'password': password,
        if (name != null && name.trim().isNotEmpty) 'name': name.trim(),
      },
    );
    return AuthUser.fromJson(res['user'] as Map<String, dynamic>);
  }

  /// `POST /auth/onboarding/role` -- attaches CREATOR, BRAND or AGENCY.
  /// Answers 409 if the email is already registered under a different role.
  Future<AuthUser> chooseRole(WorkspaceRole role) async {
    final res = await _client.post<Map<String, dynamic>>(
      '/auth/onboarding/role',
      body: {'role': role.name.toUpperCase()},
    );
    return AuthUser.fromJson(res['user'] as Map<String, dynamic>);
  }

  /// `GET /auth/me` -- the current user, or a 401 the interceptor turns into
  /// one refresh attempt before it surfaces.
  Future<AuthUser> me() async {
    final res = await _client.get<Map<String, dynamic>>('/auth/me');
    return AuthUser.fromJson(res['user'] as Map<String, dynamic>);
  }

  /// `POST /auth/logout` -- invalidates the session server-side. 204, no body.
  Future<void> logout() => _client.post<void>('/auth/logout');

  Future<void> forgotPassword(String email) =>
      _client.post<void>('/auth/forgot-password', body: {'email': email});

  /// `GET /auth/ws-token` -- short-lived token for the Socket.IO handshake,
  /// passed as `auth.token`. Needed because the socket connects cross-origin.
  Future<String> socketToken() async {
    final res = await _client.get<Map<String, dynamic>>('/auth/ws-token');
    return res['token'] as String;
  }
}
