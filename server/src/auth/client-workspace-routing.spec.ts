import {
  pathAfterWorkspaceSelection,
  postAuthContinuePath,
  resolveLandingWorkspacePath,
  resolvePostAuthRedirectPath,
  stripOnboardingFromHref,
} from '../../../client/features/auth/lib/post-auth-destination';
import { resolveImmediatePostAuthPath } from '../../../client/features/auth/lib/resolve-immediate-post-auth-path';
import { resolveCreatorOnboardingPath } from '../../../client/features/auth/lib/resolve-creator-onboarding-path';
import type { AuthUser } from '../../../client/features/auth/hooks/use-me-query';

const ORIGINAL_ENV = process.env.NEXT_PUBLIC_CREATOR_ONBOARDING_MODE;

function withOnboardingMode<T>(mode: string | undefined, fn: () => T): T {
  if (mode === undefined) {
    delete process.env.NEXT_PUBLIC_CREATOR_ONBOARDING_MODE;
  } else {
    process.env.NEXT_PUBLIC_CREATOR_ONBOARDING_MODE = mode;
  }
  try {
    return fn();
  } finally {
    if (ORIGINAL_ENV === undefined) {
      delete process.env.NEXT_PUBLIC_CREATOR_ONBOARDING_MODE;
    } else {
      process.env.NEXT_PUBLIC_CREATOR_ONBOARDING_MODE = ORIGINAL_ENV;
    }
  }
}

function createUser(overrides?: Partial<AuthUser>): AuthUser {
  return {
    id: 'user-1',
    email: 'user@example.com',
    name: 'Test User',
    roles: ['CREATOR'],
    primaryRole: 'CREATOR',
    hasCreatorProfile: true,
    hasBrandProfile: false,
    ...overrides,
  };
}

describe('Client workspace routing helpers', () => {
  // A user with no roles has to pick one before any workspace exists for them.
  // resolveImmediatePostAuthPath sends them to the role picker, preserving where
  // they were headed; resolvePostAuthRedirectPath has no workspace to choose and
  // falls back to the public home page.
  it('sends users with no roles to the role picker', () => {
    const user = createUser({
      roles: [],
      primaryRole: null,
      hasCreatorProfile: false,
    });

    expect(resolveImmediatePostAuthPath(user, '/creator/jobs')).toBe(
      '/onboarding/role?callbackUrl=%2Fcreator%2Fjobs',
    );
    expect(resolvePostAuthRedirectPath(user, '/brand/creators')).toBe('/');
  });

  it('keeps admin users on the admin namespace', () => {
    const user = createUser({
      roles: ['ADMIN', 'BRAND'],
      primaryRole: 'ADMIN',
    });

    expect(resolveImmediatePostAuthPath(user, '/admin/settings')).toBe(
      '/admin',
    );
    expect(resolvePostAuthRedirectPath(user, '/admin/settings')).toBe('/admin');
  });

  it('routes OAuth and login callbacks directly into the matching workspace namespace', () => {
    const user = createUser({
      roles: ['CREATOR', 'BRAND'],
      primaryRole: 'CREATOR',
      hasBrandProfile: true,
    });

    expect(resolveImmediatePostAuthPath(user, '/creator/opportunities')).toBe(
      '/creator/opportunities',
    );
    expect(
      pathAfterWorkspaceSelection(user, 'BRAND', '/brand/orders/42'),
    ).toBe('/brand/orders/42');
  });

  it('falls back to the selected workspace landing page when the callback points at another namespace', () => {
    const user = createUser({
      roles: ['CREATOR', 'BRAND'],
      primaryRole: 'CREATOR',
      hasBrandProfile: true,
    });

    // CREATOR_FALLBACK is the orders page: a callback into another
    // workspace's namespace is not honoured, so the creator lands home.
    expect(pathAfterWorkspaceSelection(user, 'CREATOR', '/brand/orders/42')).toBe(
      '/creator/orders',
    );
    expect(pathAfterWorkspaceSelection(user, 'BRAND', '/creator/jobs/42')).toBe(
      '/brand/creators',
    );
  });

  it('can strip onboarding prompts for pure route navigation', () => {
    const user = createUser({
      roles: ['CREATOR', 'BRAND'],
      primaryRole: 'CREATOR',
      hasBrandProfile: true,
    });

    expect(stripOnboardingFromHref('/creator/orders?onboarding=creator')).toBe(
      '/creator/orders',
    );
    expect(
      pathAfterWorkspaceSelection(
        user,
        'CREATOR',
        '/creator/orders?onboarding=creator&tab=active',
        { promptIncompleteProfileOnboarding: false },
      ),
    ).toBe('/creator/orders?tab=active');
  });

  // There is no /auth/continue route; users with nowhere specific to land go to
  // the public home page. The callbackUrl argument is intentionally ignored.
  it('sends users with no landing workspace to the home page', () => {
    expect(postAuthContinuePath(null)).toBe('/');
    expect(postAuthContinuePath('/creator/orders')).toBe('/');
  });

  describe('creator onboarding (approval_first)', () => {
    it('sends pending creators to under-review before profile completion', () => {
      withOnboardingMode(undefined, () => {
        const user = createUser({
          creatorApprovalStatus: 'PENDING',
          creatorProfileComplete: false,
        });

        expect(resolveCreatorOnboardingPath(user)).toBe('/creator/under-review');
        expect(resolveImmediatePostAuthPath(user, null)).toBe('/creator/under-review');
        expect(resolvePostAuthRedirectPath(user, null)).toBe('/creator/under-review');
      });
    });

    it('lets approved creators through even with an incomplete profile', () => {
      withOnboardingMode(undefined, () => {
        const user = createUser({
          creatorApprovalStatus: 'APPROVED',
          creatorProfileComplete: false,
        });

        expect(resolveCreatorOnboardingPath(user)).toBeNull();
      });
    });
  });

  describe('creator onboarding (profile_first)', () => {
    it('sends pending incomplete creators to profile settings', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          creatorApprovalStatus: 'PENDING',
          creatorProfileComplete: false,
        });

        expect(resolveCreatorOnboardingPath(user)).toBe('/creator/settings/profile');
        expect(resolveImmediatePostAuthPath(user, null)).toBe('/creator/settings/profile');
        expect(resolvePostAuthRedirectPath(user, null)).toBe('/creator/settings/profile');
      });
    });

    it('sends pending complete creators to under-review', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          creatorApprovalStatus: 'PENDING',
          creatorProfileComplete: true,
        });

        expect(resolveCreatorOnboardingPath(user)).toBe('/creator/under-review');
        expect(resolveImmediatePostAuthPath(user, null)).toBe('/creator/under-review');
        expect(resolvePostAuthRedirectPath(user, null)).toBe('/creator/under-review');
      });
    });

    /**
     * SELF_COMPLETED is the creator's side of "sent for admin approval": they
     * have finished the profile, and it sits until an admin sends it to the
     * review queue. Approval is blocked while the status is SELF_COMPLETED, so
     * from the creator's chair it is indistinguishable from awaiting review —
     * and it must not open the workspace, which is what it would do if it fell
     * through the ladder.
     */
    it('sends creators awaiting admin approval to under-review', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          creatorApprovalStatus: 'SELF_COMPLETED',
          creatorProfileComplete: true,
        });

        expect(resolveCreatorOnboardingPath(user)).toBe('/creator/under-review');
        expect(resolveImmediatePostAuthPath(user, null)).toBe('/creator/under-review');
        expect(resolvePostAuthRedirectPath(user, null)).toBe('/creator/under-review');
      });
    });

    /**
     * Approval is the end of the ladder: an approved creator goes to their
     * orders whether or not every profile field is filled in. The gaps are
     * caught where they matter, by the per-order completion gate, not by
     * keeping the creator out of the list of orders they were approved for.
     */
    it('sends every approved creator to orders, complete profile or not', () => {
      withOnboardingMode('profile_first', () => {
        for (const complete of [true, false]) {
          const user = createUser({
            creatorApprovalStatus: 'APPROVED',
            creatorProfileComplete: complete,
          });

          expect(resolveCreatorOnboardingPath(user)).toBeNull();
          expect(resolveImmediatePostAuthPath(user, null)).toBe('/creator/orders');
          expect(resolvePostAuthRedirectPath(user, null)).toBe('/creator/orders');
        }
      });
    });

    it('lets approved complete creators into the workspace', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          creatorApprovalStatus: 'APPROVED',
          creatorProfileComplete: true,
        });

        expect(resolveCreatorOnboardingPath(user)).toBeNull();
        expect(resolveImmediatePostAuthPath(user, null)).toBe('/creator/orders');
      });
    });

    it('does not force brand-primary dual-role users into creator onboarding', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          roles: ['BRAND', 'CREATOR'],
          primaryRole: 'BRAND',
          hasBrandProfile: true,
          hasCreatorProfile: true,
          creatorApprovalStatus: 'APPROVED',
          creatorProfileComplete: false,
        });

        expect(resolveCreatorOnboardingPath(user, null)).toBeNull();
        expect(resolveImmediatePostAuthPath(user, null)).toBe('/brand/creators');
        expect(resolvePostAuthRedirectPath(user, null)).toBe('/brand/creators');
      });
    });

    it('still applies creator onboarding for brand-primary users targeting creator callback URLs', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          roles: ['BRAND', 'CREATOR'],
          primaryRole: 'BRAND',
          hasBrandProfile: true,
          hasCreatorProfile: true,
          // A state that still redirects, so this stays a test of the
          // callback namespace rule rather than of the approval ladder.
          creatorApprovalStatus: 'PENDING',
          creatorProfileComplete: false,
        });

        expect(
          resolveCreatorOnboardingPath(user, '/creator/settings/profile'),
        ).toBe('/creator/settings/profile');
        expect(
          resolveImmediatePostAuthPath(user, '/creator/settings/profile'),
        ).toBe('/creator/settings/profile');
      });
    });
  });

  /**
   * `resolveLandingWorkspacePath` answers a different question from the ones
   * above: not "where did this sign-in want to go" but "this tab was closed
   * and reopened at `/` — where does this person work?". It is called from the
   * server, by app/(main)/page.tsx and the session-restore route, and it gets
   * only the fields `/auth/me` returns, never a full AuthUser.
   *
   * That is why it has to repeat the onboarding gate rather than lean on the
   * client-side CreatorOnboardingGuard: the guard would bounce an unfinished
   * creator off the orders page, but only after the browser had rendered it.
   */
  describe('landing path for a reopened tab', () => {
    it('sends an approved creator to their orders', () => {
      withOnboardingMode('profile_first', () => {
        expect(
          resolveLandingWorkspacePath({
            primaryRole: 'CREATOR',
            roles: ['CREATOR'],
            creatorApprovalStatus: 'APPROVED',
            creatorProfileComplete: true,
          }),
        ).toBe('/creator/orders');
      });
    });

    it('keeps an unfinished creator on the step they are on', () => {
      withOnboardingMode('profile_first', () => {
        expect(
          resolveLandingWorkspacePath({
            primaryRole: 'CREATOR',
            roles: ['CREATOR'],
            creatorApprovalStatus: 'PENDING',
            creatorProfileComplete: false,
          }),
        ).toBe('/creator/settings/profile');

        expect(
          resolveLandingWorkspacePath({
            primaryRole: 'CREATOR',
            roles: ['CREATOR'],
            creatorApprovalStatus: 'PENDING',
            creatorProfileComplete: true,
          }),
        ).toBe('/creator/under-review');

        expect(
          resolveLandingWorkspacePath({
            primaryRole: 'CREATOR',
            roles: ['CREATOR'],
            creatorApprovalStatus: 'WITHDRAWN',
            creatorProfileComplete: true,
          }),
        ).toBe('/creator/settings/profile');
      });
    });

    it('sends a creator awaiting admin approval to under-review', () => {
      withOnboardingMode('profile_first', () => {
        expect(
          resolveLandingWorkspacePath({
            primaryRole: 'CREATOR',
            roles: ['CREATOR'],
            creatorApprovalStatus: 'SELF_COMPLETED',
            creatorProfileComplete: true,
          }),
        ).toBe('/creator/under-review');
      });
    });

    it('sends every approved creator to orders, complete profile or not', () => {
      withOnboardingMode('profile_first', () => {
        for (const complete of [true, false]) {
          expect(
            resolveLandingWorkspacePath({
              primaryRole: 'CREATOR',
              roles: ['CREATOR'],
              creatorApprovalStatus: 'APPROVED',
              creatorProfileComplete: complete,
            }),
          ).toBe('/creator/orders');
        }
      });
    });

    /**
     * The landing path and the post-login path have to agree for a creator,
     * because they are now the same page. If one of the two constants is
     * changed alone this fails.
     */
    it('agrees with the post-login destination for an approved creator', () => {
      withOnboardingMode('profile_first', () => {
        const user = createUser({
          creatorApprovalStatus: 'APPROVED',
          creatorProfileComplete: true,
        });

        expect(resolveLandingWorkspacePath(user)).toBe(
          resolveImmediatePostAuthPath(user, null),
        );
      });
    });

    it('leaves the other workspaces where they were', () => {
      expect(
        resolveLandingWorkspacePath({
          primaryRole: 'BRAND',
          roles: ['BRAND'],
        }),
      ).toBe('/brand/creators');
      expect(
        resolveLandingWorkspacePath({
          primaryRole: 'AGENCY',
          roles: ['AGENCY'],
        }),
      ).toBe('/agency/creators');
      expect(
        resolveLandingWorkspacePath({
          primaryRole: 'ADMIN',
          roles: ['ADMIN'],
        }),
      ).toBe('/admin/creators');
    });

    it('leaves a visitor with no workspace on the public page', () => {
      expect(resolveLandingWorkspacePath(null)).toBeNull();
      expect(resolveLandingWorkspacePath({ primaryRole: null, roles: [] })).toBeNull();
    });
  });
});
