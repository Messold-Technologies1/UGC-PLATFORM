import 'package:json_annotation/json_annotation.dart';

part 'auth_user.g.dart';

/// The workspace role one account holds.
///
/// The server enforces that an email is exactly one of these
/// (`POST /auth/onboarding/role` answers 409 on a mismatch), and a signup can
/// land role-less -- hence [unknown], which routes to the role picker rather
/// than failing to parse.
enum WorkspaceRole {
  @JsonValue('CREATOR')
  creator,
  @JsonValue('BRAND')
  brand,
  @JsonValue('AGENCY')
  agency,
  @JsonValue('ADMIN')
  admin,
  @JsonValue(null)
  unknown;

  bool get isCreator => this == WorkspaceRole.creator;
  bool get isBrand => this == WorkspaceRole.brand;
}

/// The signed-in user, as `GET /auth/me` returns it under `user`.
///
/// Deliberately permissive: `unknownEnumValue` and nullable fields mean a new
/// field or role added server-side cannot crash an app already in the store.
@JsonSerializable(createToJson: false)
class AuthUser {
  const AuthUser({
    required this.id,
    required this.email,
    this.name,
    this.role = WorkspaceRole.unknown,
    this.hasBrandProfile = false,
    this.creatorProfileId,
    this.phoneVerified = false,
  });

  final String id;
  final String email;
  final String? name;

  @JsonKey(unknownEnumValue: WorkspaceRole.unknown)
  final WorkspaceRole role;

  final bool hasBrandProfile;
  final String? creatorProfileId;
  final bool phoneVerified;

  /// True when the account exists but has not picked creator/brand/agency yet.
  bool get needsRole => role == WorkspaceRole.unknown;

  String get displayName =>
      (name != null && name!.trim().isNotEmpty) ? name!.trim() : email;

  factory AuthUser.fromJson(Map<String, dynamic> json) =>
      _$AuthUserFromJson(json);
}
