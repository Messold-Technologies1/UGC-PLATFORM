import 'package:material_ui/material_ui.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_exception.dart';
import '../../../theme/gc_colors.dart';
import '../../../theme/gc_spacing.dart';
import '../../../theme/gc_typography.dart';
import '../application/auth_controller.dart';

/// Email + password sign-in, against `POST /auth/login`.
///
/// Matches the `Login` board on the design canvas.
class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _email = TextEditingController();
  final _password = TextEditingController();

  bool _submitting = false;
  bool _obscure = true;
  String? _error;

  @override
  void dispose() {
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!_formKey.currentState!.validate() || _submitting) return;

    FocusScope.of(context).unfocus();
    setState(() {
      _submitting = true;
      _error = null;
    });

    try {
      await ref
          .read(authControllerProvider.notifier)
          .signIn(email: _email.text.trim(), password: _password.text);
      // No navigation here: the router watches auth state and moves on its own.
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    // A message set by the controller when a session expired on its own.
    final expired = switch (ref.watch(authControllerProvider)) {
      AuthSignedOut(:final message) => message,
      _ => null,
    };

    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(
              horizontal: GcSpacing.xl,
              vertical: GcSpacing.xxl,
            ),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 420),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'GoCollab',
                      style: GcTypography.display.copyWith(
                        color: GcColors.primary,
                      ),
                    ),
                    const SizedBox(height: GcSpacing.sm),
                    Text(
                      'Sign in to your account',
                      style: GcTypography.bodyLg.copyWith(
                        color: GcColors.mutedForeground,
                      ),
                    ),
                    const SizedBox(height: GcSpacing.xxl),

                    if (_error != null || expired != null) ...[
                      _ErrorBanner(message: _error ?? expired!),
                      const SizedBox(height: GcSpacing.lg),
                    ],

                    TextFormField(
                      controller: _email,
                      keyboardType: TextInputType.emailAddress,
                      textInputAction: TextInputAction.next,
                      autofillHints: const [AutofillHints.email],
                      autocorrect: false,
                      decoration: const InputDecoration(
                        labelText: 'Email',
                        hintText: 'you@company.com',
                      ),
                      validator: (v) {
                        final value = v?.trim() ?? '';
                        if (value.isEmpty) return 'Enter your email';
                        if (!value.contains('@')) return 'Enter a valid email';
                        return null;
                      },
                    ),
                    const SizedBox(height: GcSpacing.lg),

                    TextFormField(
                      controller: _password,
                      obscureText: _obscure,
                      textInputAction: TextInputAction.done,
                      autofillHints: const [AutofillHints.password],
                      onFieldSubmitted: (_) => _submit(),
                      decoration: InputDecoration(
                        labelText: 'Password',
                        suffixIcon: IconButton(
                          icon: Icon(
                            _obscure
                                ? Icons.visibility_outlined
                                : Icons.visibility_off_outlined,
                          ),
                          onPressed: () => setState(() => _obscure = !_obscure),
                          tooltip: _obscure ? 'Show password' : 'Hide password',
                        ),
                      ),
                      validator: (v) => (v == null || v.isEmpty)
                          ? 'Enter your password'
                          : null,
                    ),

                    Align(
                      alignment: Alignment.centerRight,
                      child: TextButton(
                        onPressed: _submitting ? null : () {},
                        child: const Text('Forgot password?'),
                      ),
                    ),
                    const SizedBox(height: GcSpacing.sm),

                    FilledButton(
                      onPressed: _submitting ? null : _submit,
                      child: _submitting
                          ? const SizedBox.square(
                              dimension: 20,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: GcColors.primaryForeground,
                              ),
                            )
                          : const Text('Sign in'),
                    ),
                    const SizedBox(height: GcSpacing.lg),

                    // Wrap, not Row: at the largest accessibility text size
                    // these two pieces do not fit side by side on a 393pt
                    // screen, and a Row would clip the link outright.
                    Wrap(
                      alignment: WrapAlignment.center,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(
                          'New to GoCollab?',
                          style: GcTypography.body.copyWith(
                            color: GcColors.mutedForeground,
                          ),
                        ),
                        TextButton(
                          onPressed: _submitting ? null : () {},
                          child: const Text('Create an account'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _ErrorBanner extends StatelessWidget {
  const _ErrorBanner({required this.message});

  final String message;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(GcSpacing.md),
      decoration: BoxDecoration(
        color: GcColors.blush100,
        borderRadius: GcRadius.allMd,
        border: Border.all(color: GcColors.blush200),
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Icon(Icons.error_outline, size: 18, color: GcColors.deepPink),
          const SizedBox(width: GcSpacing.sm),
          Expanded(
            child: Text(
              message,
              style: GcTypography.body.copyWith(color: GcColors.deepPink),
            ),
          ),
        ],
      ),
    );
  }
}
