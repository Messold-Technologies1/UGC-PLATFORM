import 'package:json_annotation/json_annotation.dart';

part 'creator_summary.g.dart';

/// One card in the discovery list, as `GET /creators` returns it.
///
/// Mirrors `CreatorPublicListItemDto`. That DTO marks nearly every field
/// optional, and the endpoint deliberately omits phone numbers and Instagram
/// URLs from the public list, so everything here is nullable but `id`.
@JsonSerializable(createToJson: false)
class CreatorSummary {
  const CreatorSummary({
    required this.id,
    this.publicName,
    this.bio,
    this.city,
    this.stateName,
    this.countryName,
    this.age,
    this.gender,
    this.profileImageUrl,
    this.thumbnailUrl,
    this.introVideoUrl,
    this.previewVideoUrl,
    this.avgRating,
    this.firstOrderFree = false,
    this.firstOrderFreeEligible = false,
  });

  final String id;

  @JsonKey(readValue: _readName)
  final String? publicName;

  final String? bio;
  final String? city;
  final String? stateName;
  final String? countryName;
  final int? age;
  final String? gender;

  final String? profileImageUrl;
  final String? thumbnailUrl;
  final String? introVideoUrl;
  final String? previewVideoUrl;

  /// Sent as a decimal string ("4.75"), not a number -- Prisma serialises
  /// `Decimal` that way, so parsing is the caller's job.
  final String? avgRating;

  /// The creator's own promo.
  final bool firstOrderFree;

  /// Whether *this* brand can still use it. Only meaningful when signed in as
  /// a brand; the endpoint computes it per brand profile.
  final bool firstOrderFreeEligible;

  double? get rating => avgRating == null ? null : double.tryParse(avgRating!);

  /// Best image for a card, falling back through what the API may send.
  String? get cardImageUrl => profileImageUrl ?? thumbnailUrl;

  /// "Kolkata, West Bengal" -- skips whichever parts are missing.
  String get location =>
      [city, stateName].where((p) => p != null && p.isNotEmpty).join(', ');

  /// The list DTO has carried the display name under more than one key as the
  /// admin "public name" feature landed; accept either rather than show blanks.
  static Object? _readName(Map json, String field) =>
      json['publicName'] ?? json['name'] ?? json['displayName'];

  factory CreatorSummary.fromJson(Map<String, dynamic> json) =>
      _$CreatorSummaryFromJson(json);
}

/// The `{ items, total, page, limit }` envelope the list endpoints use.
class Paginated<T> {
  const Paginated({
    required this.items,
    required this.total,
    required this.page,
    required this.limit,
  });

  final List<T> items;
  final int total;
  final int page;
  final int limit;

  bool get hasMore => page * limit < total;

  factory Paginated.fromJson(
    Map<String, dynamic> json,
    T Function(Map<String, dynamic>) itemFromJson,
  ) {
    final raw = (json['items'] as List?) ?? const [];
    return Paginated(
      items: raw
          .whereType<Map<String, dynamic>>()
          .map(itemFromJson)
          .toList(growable: false),
      total: (json['total'] as num?)?.toInt() ?? raw.length,
      page: (json['page'] as num?)?.toInt() ?? 1,
      limit: (json['limit'] as num?)?.toInt() ?? raw.length,
    );
  }
}
