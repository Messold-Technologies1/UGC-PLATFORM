// GENERATED FILE - DO NOT EDIT BY HAND.
//
// Source: design/gocollab.tokens.json (GoCollab design system v1,
// synced from client/app/globals.css on 2026-12-28).
// Regenerate with: node tool/gen_tokens.mjs

import 'package:flutter/widgets.dart';

/// The GoCollab type scale.
///
/// `letterSpacing` is stored in the tokens as a CSS em value; Flutter wants
/// logical pixels, so each one is pre-multiplied by its own font size here.
abstract final class GcTypography {
  /// Satoshi ships with the web client. Until the .otf files are added to
  /// `assets/fonts/`, this resolves to the platform default and everything
  /// still lays out correctly -- only the letterforms differ.
  static const String fontFamily = 'Satoshi';

  /// Large page titles (text-4xl).
  static const TextStyle display = TextStyle(
    fontFamily: fontFamily,
    fontSize: 36,
    height: 1.1111,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.900,
  );

  /// Page titles (text-3xl).
  static const TextStyle titleLg = TextStyle(
    fontFamily: fontFamily,
    fontSize: 30,
    height: 1.2,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.750,
  );

  /// Section titles (text-2xl).
  static const TextStyle title = TextStyle(
    fontFamily: fontFamily,
    fontSize: 24,
    height: 1.3333,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.600,
  );

  /// Card group headings (text-xl).
  static const TextStyle heading = TextStyle(
    fontFamily: fontFamily,
    fontSize: 20,
    height: 1.4,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.500,
  );

  /// Sub-headings (text-lg).
  static const TextStyle subheading = TextStyle(
    fontFamily: fontFamily,
    fontSize: 18,
    height: 1.5556,
    fontWeight: FontWeight.w700,
    letterSpacing: -0.450,
  );

  /// Inputs on small screens and lead copy (text-base).
  static const TextStyle bodyLg = TextStyle(
    fontFamily: fontFamily,
    fontSize: 16,
    height: 1.5,
    fontWeight: FontWeight.w400,
  );

  /// Default body text (text-sm).
  static const TextStyle body = TextStyle(
    fontFamily: fontFamily,
    fontSize: 14,
    height: 1.4286,
    fontWeight: FontWeight.w400,
  );

  /// Buttons, labels, tabs.
  static const TextStyle label = TextStyle(
    fontFamily: fontFamily,
    fontSize: 14,
    height: 1.4286,
    fontWeight: FontWeight.w500,
  );

  /// Badges and meta text (text-xs).
  static const TextStyle caption = TextStyle(
    fontFamily: fontFamily,
    fontSize: 12,
    height: 1.3333,
    fontWeight: FontWeight.w500,
  );
}
