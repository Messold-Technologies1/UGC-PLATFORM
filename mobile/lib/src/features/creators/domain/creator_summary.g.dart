// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'creator_summary.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

CreatorSummary _$CreatorSummaryFromJson(Map<String, dynamic> json) =>
    CreatorSummary(
      id: json['id'] as String,
      publicName: CreatorSummary._readName(json, 'publicName') as String?,
      bio: json['bio'] as String?,
      city: json['city'] as String?,
      stateName: json['stateName'] as String?,
      countryName: json['countryName'] as String?,
      age: (json['age'] as num?)?.toInt(),
      gender: json['gender'] as String?,
      profileImageUrl: json['profileImageUrl'] as String?,
      thumbnailUrl: json['thumbnailUrl'] as String?,
      introVideoUrl: json['introVideoUrl'] as String?,
      previewVideoUrl: json['previewVideoUrl'] as String?,
      avgRating: json['avgRating'] as String?,
      firstOrderFree: json['firstOrderFree'] as bool? ?? false,
      firstOrderFreeEligible: json['firstOrderFreeEligible'] as bool? ?? false,
    );
