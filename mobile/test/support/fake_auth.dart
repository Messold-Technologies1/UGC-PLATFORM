import 'package:gocollab_mobile/src/features/auth/application/auth_controller.dart';
import 'package:gocollab_mobile/src/features/creators/application/browse_controller.dart';
import 'package:gocollab_mobile/src/features/auth/domain/auth_user.dart';

const brandUser = AuthUser(
  id: 'user_brand',
  email: 'brand@example.com',
  name: 'Acme Co',
  role: WorkspaceRole.brand,
  hasBrandProfile: true,
);

const creatorUser = AuthUser(
  id: 'user_creator',
  email: 'creator@example.com',
  name: 'Riya',
  role: WorkspaceRole.creator,
);

/// An [AuthController] pinned to one state.
///
/// Overrides `build` so the real one's `Future.microtask(restore)` never runs
/// -- that would reach for [ApiClient], which needs a platform directory the
/// test binding does not provide.
class FakeAuthController extends AuthController {
  FakeAuthController(this._initial);

  final AuthState _initial;

  @override
  AuthState build() => _initial;
}

/// A browse list that is simply empty, and never calls the API.
class FakeBrowseController extends BrowseController {
  @override
  BrowseState build() => const BrowseState();
}
