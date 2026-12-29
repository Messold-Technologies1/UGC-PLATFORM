import 'package:dio/dio.dart';

import '../../../core/network/api_client.dart';
import '../domain/creator_summary.dart';

/// Typed wrapper over the `/creators` controller.
///
/// `GET /creators` is behind `OptionalJwtAuthGuard`: it answers for guests and
/// enriches each card when a brand is signed in, so no token is required.
class CreatorsApi {
  const CreatorsApi(this._client);

  final ApiClient _client;

  Future<Paginated<CreatorSummary>> list({
    int page = 1,
    int limit = 20,
    String? city,
    String? gender,
    int? minAge,
    int? maxAge,
    List<String> contentCategory = const [],
    List<String> language = const [],
    List<String> creatorType = const [],
    bool? onLocationAvailable,
    CancelToken? cancelToken,
  }) async {
    final res = await _client.get<Map<String, dynamic>>(
      '/creators',
      // Omit rather than send nulls: the ValidationPipe runs with
      // `forbidNonWhitelisted`, and Express is configured with the `extended`
      // query parser, so repeated keys arrive as real arrays.
      query: {
        'page': page,
        'limit': limit,
        if (city != null && city.isNotEmpty) 'city': city,
        'gender': ?gender,
        'minAge': ?minAge,
        'maxAge': ?maxAge,
        if (contentCategory.isNotEmpty) 'contentCategory': contentCategory,
        if (language.isNotEmpty) 'language': language,
        if (creatorType.isNotEmpty) 'creatorType': creatorType,
        'onLocationAvailable': ?onLocationAvailable,
      },
      cancelToken: cancelToken,
    );
    return Paginated.fromJson(res, CreatorSummary.fromJson);
  }

  /// `GET /creators/:id` -- the full profile behind a discovery card.
  Future<Map<String, dynamic>> byId(String id) =>
      _client.get<Map<String, dynamic>>('/creators/$id');

  /// `GET /creators/public/:slug` -- the shareable public profile page.
  Future<Map<String, dynamic>> bySlug(String slug) =>
      _client.get<Map<String, dynamic>>('/creators/public/$slug');

  /// `GET /creators/:id/rating-reviews`
  Future<Map<String, dynamic>> reviews(String id) =>
      _client.get<Map<String, dynamic>>('/creators/$id/rating-reviews');

  /// `GET /creators/facet-options` -- the filter catalogue (categories,
  /// appearance, occupation...). Worth caching for a session.
  Future<Map<String, dynamic>> facetOptions() =>
      _client.get<Map<String, dynamic>>('/creators/facet-options');

  /// `GET /creators/profile/me` -- the signed-in creator's own profile.
  Future<Map<String, dynamic>> myProfile() =>
      _client.get<Map<String, dynamic>>('/creators/profile/me');

  /// `GET /creators/profile/me/completeness` -- drives the onboarding
  /// checklist on the creator side.
  Future<Map<String, dynamic>> myCompleteness() =>
      _client.get<Map<String, dynamic>>('/creators/profile/me/completeness');
}
