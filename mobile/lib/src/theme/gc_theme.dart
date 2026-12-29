import 'package:material_ui/material_ui.dart';

import 'gc_colors.dart';
import 'gc_spacing.dart';
import 'gc_typography.dart';

/// Maps the GoCollab tokens onto a Material [ThemeData].
///
/// The token file names its colours after shadcn/ui's CSS variables, which do
/// not line up one-for-one with Material's [ColorScheme]. The mapping below is
/// the closest honest fit; anything with no Material equivalent (the `gc*`
/// profile palette, the sticker tones, the blush/plum ramps) stays reachable
/// as a constant on [GcColors].
abstract final class GcTheme {
  static ThemeData get light {
    const scheme = ColorScheme(
      brightness: Brightness.light,
      primary: GcColors.primary,
      onPrimary: GcColors.primaryForeground,
      primaryContainer: GcColors.accent,
      onPrimaryContainer: GcColors.accentForeground,
      secondary: GcColors.secondary,
      onSecondary: GcColors.secondaryForeground,
      secondaryContainer: GcColors.muted,
      onSecondaryContainer: GcColors.secondaryForeground,
      tertiary: GcColors.gcBrand,
      onTertiary: GcColors.primaryForeground,
      error: GcColors.destructive,
      onError: GcColors.destructiveForeground,
      errorContainer: GcColors.blush100,
      onErrorContainer: GcColors.deepPink,
      surface: GcColors.background,
      onSurface: GcColors.foreground,
      surfaceContainerLowest: GcColors.card,
      surfaceContainerLow: GcColors.background,
      surfaceContainer: GcColors.muted,
      surfaceContainerHigh: GcColors.secondary,
      surfaceContainerHighest: GcColors.gcSurface,
      onSurfaceVariant: GcColors.mutedForeground,
      outline: GcColors.border,
      outlineVariant: GcColors.gcLine,
    );

    final text = const TextTheme(
      displaySmall: GcTypography.display,
      headlineMedium: GcTypography.titleLg,
      headlineSmall: GcTypography.title,
      titleLarge: GcTypography.heading,
      titleMedium: GcTypography.subheading,
      titleSmall: GcTypography.label,
      bodyLarge: GcTypography.bodyLg,
      bodyMedium: GcTypography.body,
      bodySmall: GcTypography.caption,
      labelLarge: GcTypography.label,
      labelMedium: GcTypography.label,
      labelSmall: GcTypography.caption,
    ).apply(bodyColor: GcColors.foreground, displayColor: GcColors.foreground);

    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: GcColors.background,
      fontFamily: GcTypography.fontFamily,
      textTheme: text,
      splashFactory: InkSparkle.splashFactory,

      appBarTheme: const AppBarTheme(
        backgroundColor: GcColors.background,
        foregroundColor: GcColors.foreground,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        scrolledUnderElevation: 0.5,
        centerTitle: false,
        titleTextStyle: GcTypography.heading,
      ),

      cardTheme: CardThemeData(
        color: GcColors.card,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        margin: EdgeInsets.zero,
        shape: const RoundedRectangleBorder(
          borderRadius: GcRadius.allLg,
          side: BorderSide(color: GcColors.border),
        ),
      ),

      dividerTheme: const DividerThemeData(
        color: GcColors.border,
        thickness: 1,
        space: 1,
      ),

      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          backgroundColor: GcColors.primary,
          foregroundColor: GcColors.primaryForeground,
          disabledBackgroundColor: GcColors.muted,
          disabledForegroundColor: GcColors.mutedForeground,
          minimumSize: const Size.fromHeight(48),
          textStyle: GcTypography.label,
          shape: const RoundedRectangleBorder(borderRadius: GcRadius.allMd),
        ),
      ),

      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          foregroundColor: GcColors.foreground,
          minimumSize: const Size.fromHeight(48),
          textStyle: GcTypography.label,
          side: const BorderSide(color: GcColors.border),
          shape: const RoundedRectangleBorder(borderRadius: GcRadius.allMd),
        ),
      ),

      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          foregroundColor: GcColors.primary,
          textStyle: GcTypography.label,
        ),
      ),

      inputDecorationTheme: InputDecorationThemeData(
        filled: true,
        fillColor: GcColors.card,
        // 16pt, not the 14pt body size: anything smaller makes iOS Safari and
        // some Android keyboards zoom the field on focus.
        hintStyle: GcTypography.bodyLg.copyWith(
          color: GcColors.mutedForeground,
        ),
        labelStyle: GcTypography.label,
        contentPadding: const EdgeInsets.symmetric(
          horizontal: GcSpacing.md,
          vertical: GcSpacing.md + 2,
        ),
        border: _inputBorder(GcColors.input),
        enabledBorder: _inputBorder(GcColors.input),
        focusedBorder: _inputBorder(GcColors.ring, width: 2),
        errorBorder: _inputBorder(GcColors.destructive),
        focusedErrorBorder: _inputBorder(GcColors.destructive, width: 2),
      ),

      chipTheme: ChipThemeData(
        backgroundColor: GcColors.muted,
        selectedColor: GcColors.accent,
        labelStyle: GcTypography.caption,
        side: const BorderSide(color: GcColors.border),
        shape: const RoundedRectangleBorder(borderRadius: GcRadius.allPill),
        padding: const EdgeInsets.symmetric(
          horizontal: GcSpacing.md,
          vertical: GcSpacing.xs,
        ),
      ),

      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: GcColors.card,
        surfaceTintColor: Colors.transparent,
        indicatorColor: GcColors.accent,
        elevation: 0,
        height: 64,
        labelTextStyle: WidgetStatePropertyAll(GcTypography.caption),
      ),

      snackBarTheme: const SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: GcColors.foreground,
        contentTextStyle: TextStyle(color: GcColors.background, fontSize: 14),
      ),

      progressIndicatorTheme: const ProgressIndicatorThemeData(
        color: GcColors.primary,
      ),
    );
  }

  static OutlineInputBorder _inputBorder(Color color, {double width = 1}) =>
      OutlineInputBorder(
        borderRadius: GcRadius.allMd,
        borderSide: BorderSide(color: color, width: width),
      );
}
