import 'package:dio/dio.dart';

/// A server or transport failure, reduced to something the UI can show.
///
/// The NestJS `ValidationPipe` answers a bad body with
/// `{ statusCode, message: string | string[], error }`, so [message] flattens
/// both shapes. [fieldErrors] keeps the raw list when it is there, for forms
/// that want to mark individual inputs.
class ApiException implements Exception {
  ApiException({
    required this.message,
    this.statusCode,
    this.fieldErrors = const [],
    this.isNetworkFailure = false,
  });

  final String message;
  final int? statusCode;
  final List<String> fieldErrors;

  /// True when the request never reached the server (no connectivity, DNS
  /// failure, timeout). Worth a "check your connection" message and a retry
  /// button rather than the server's text.
  final bool isNetworkFailure;

  bool get isUnauthorized => statusCode == 401;
  bool get isForbidden => statusCode == 403;
  bool get isNotFound => statusCode == 404;

  factory ApiException.fromDio(DioException e) {
    switch (e.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.transformTimeout:
        return ApiException(
          message: 'The server took too long to respond. Please try again.',
          isNetworkFailure: true,
        );
      case DioExceptionType.connectionError:
      case DioExceptionType.unknown:
        return ApiException(
          message: 'Could not reach GoCollab. Check your connection.',
          isNetworkFailure: true,
        );
      case DioExceptionType.cancel:
        return ApiException(message: 'Request cancelled');
      case DioExceptionType.badCertificate:
        return ApiException(message: 'The server certificate was rejected.');
      case DioExceptionType.badResponse:
        break;
    }

    final status = e.response?.statusCode;
    final data = e.response?.data;

    if (data is Map) {
      final raw = data['message'];
      if (raw is List) {
        final errors = raw.map((m) => m.toString()).toList();
        return ApiException(
          message: errors.isEmpty ? _fallbackFor(status) : errors.first,
          statusCode: status,
          fieldErrors: errors,
        );
      }
      if (raw is String && raw.isNotEmpty) {
        return ApiException(message: raw, statusCode: status);
      }
    }

    return ApiException(message: _fallbackFor(status), statusCode: status);
  }

  static String _fallbackFor(int? status) => switch (status) {
    400 => 'That request was not valid.',
    401 => 'Please sign in again.',
    403 => 'You do not have access to that.',
    404 => 'Not found.',
    409 => 'That conflicts with something that already exists.',
    429 => 'Too many attempts. Please wait a moment.',
    _ when status != null && status >= 500 =>
      'Something went wrong on our end. Please try again.',
    _ => 'Something went wrong.',
  };

  @override
  String toString() => 'ApiException($statusCode): $message';
}
