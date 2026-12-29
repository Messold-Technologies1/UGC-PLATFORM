/// Build-time configuration.
///
/// Values come from `--dart-define`, so a release build never carries a
/// development host. Nothing here is a secret: the API base URL is visible in
/// any app bundle. Real secrets stay on the server.
///
/// ```sh
/// flutter run --dart-define=GC_API_BASE_URL=http://10.0.2.2:3000/api
/// ```
abstract final class Env {
  /// Base URL of the NestJS API, including its global `/api` prefix.
  ///
  /// The default targets an Android emulator talking to a server on the host
  /// machine (`10.0.2.2` is the emulator's alias for the host's loopback).
  /// On an iOS simulator the host is reachable as `localhost`; on a physical
  /// device, pass your machine's LAN address.
  static const String apiBaseUrl = String.fromEnvironment(
    'GC_API_BASE_URL',
    defaultValue: 'http://10.0.2.2:3000/api',
  );

  /// Origin for the Socket.IO connection (no `/api` prefix: the gateway is
  /// mounted at the server root).
  static const String socketUrl = String.fromEnvironment(
    'GC_SOCKET_URL',
    defaultValue: 'http://10.0.2.2:3000',
  );

  /// Logs every request and response body when true. Off by default so a
  /// release build cannot print auth cookies or personal data to logcat.
  static const bool logNetwork = bool.fromEnvironment('GC_LOG_NETWORK');

  static bool get isLocalhost =>
      apiBaseUrl.contains('10.0.2.2') || apiBaseUrl.contains('localhost');
}
