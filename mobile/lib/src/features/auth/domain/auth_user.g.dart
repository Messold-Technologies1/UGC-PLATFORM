// GENERATED CODE - DO NOT MODIFY BY HAND

part of 'auth_user.dart';

// **************************************************************************
// JsonSerializableGenerator
// **************************************************************************

AuthUser _$AuthUserFromJson(Map<String, dynamic> json) => AuthUser(
  id: json['id'] as String,
  email: json['email'] as String,
  name: json['name'] as String?,
  role: json.containsKey('role')
      ? ($enumDecodeNullable(
              _$WorkspaceRoleEnumMap,
              json['role'],
              unknownValue: WorkspaceRole.unknown,
            ) ??
            WorkspaceRole.unknown)
      : WorkspaceRole.unknown,
  hasBrandProfile: json['hasBrandProfile'] as bool? ?? false,
  creatorProfileId: json['creatorProfileId'] as String?,
  phoneVerified: json['phoneVerified'] as bool? ?? false,
);

const _$WorkspaceRoleEnumMap = {
  WorkspaceRole.creator: 'CREATOR',
  WorkspaceRole.brand: 'BRAND',
  WorkspaceRole.agency: 'AGENCY',
  WorkspaceRole.admin: 'ADMIN',
  WorkspaceRole.unknown: null,
};
