import 'package:material_ui/material_ui.dart';

import '../../../theme/gc_colors.dart';
import '../../../theme/gc_spacing.dart';
import '../../../theme/gc_typography.dart';

/// Shown while `GET /auth/me` decides whether the stored cookies still work.
class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return const Scaffold(
      body: Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              'GoCollab',
              style: TextStyle(
                fontFamily: GcTypography.fontFamily,
                fontSize: 36,
                fontWeight: FontWeight.w700,
                letterSpacing: -0.9,
                color: GcColors.primary,
              ),
            ),
            SizedBox(height: GcSpacing.xl),
            SizedBox.square(
              dimension: 22,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
          ],
        ),
      ),
    );
  }
}
