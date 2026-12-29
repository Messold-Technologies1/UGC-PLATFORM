// GENERATED FILE - DO NOT EDIT BY HAND.
//
// Source: design/gocollab.tokens.json (GoCollab design system v1,
// synced from client/app/globals.css on 2026-12-28).
// Regenerate with: node tool/gen_tokens.mjs

import 'package:flutter/widgets.dart';

/// Every colour in the GoCollab design system, as a flat set of constants.
///
/// The system currently ships a single light theme; when a dark theme is added
/// to the token file this class gains a second set and [GcTheme] picks between
/// them. Prefer reading colours from `Theme.of(context).colorScheme` where one
/// exists -- reach in here for the brand-specific ones that Material has no
/// slot for (the `gc*` profile-page palette, the sticker tones, the ramps).
abstract final class GcColors {
  /// Defined in globals.css.
  static const Color skeletonColor = Color(0xFFECE7DD);

  /// Defined in globals.css.
  static const Color skeletonDarkColor = Color(0xFF26221C);

  /// Page background. Text on it uses foreground.
  static const Color background = Color(0xFFFFFEFE);

  /// Body and heading text on background and card.
  static const Color foreground = Color(0xFF181212);

  /// Card surfaces.
  static const Color card = Color(0xFFFFFFFF);

  /// Text on card.
  static const Color cardForeground = Color(0xFF181212);

  /// Menus and popovers.
  static const Color popover = Color(0xFFFFFFFF);

  /// Text on popover.
  static const Color popoverForeground = Color(0xFF181212);

  /// Main actions, links, focus. The app applies the rose theme by default, so this is the rose value.
  static const Color primary = Color(0xFFE11D48);

  /// Text on primary.
  static const Color primaryForeground = Color(0xFFFFF1F2);

  /// Secondary buttons and badges.
  static const Color secondary = Color(0xFFF6F4F4);

  /// Text on secondary.
  static const Color secondaryForeground = Color(0xFF2A2525);

  /// Quiet fills, tab track, hover.
  static const Color muted = Color(0xFFFAF6F6);

  /// Supporting text and placeholders on background and card.
  static const Color mutedForeground = Color(0xFF7B7272);

  /// Soft highlight fill.
  static const Color accent = Color(0xFFFFE4E6);

  /// Text on accent.
  static const Color accentForeground = Color(0xFFBE123C);

  /// Errors and destructive actions.
  static const Color destructive = Color(0xFFFB2C36);

  /// Text on a solid destructive fill.
  static const Color destructiveForeground = Color(0xFFFEF2F2);

  /// Card and divider borders.
  static const Color border = Color(0xFFEAE6E6);

  /// Input borders and unchecked switch track.
  static const Color input = Color(0xFFEAE6E6);

  /// Focus ring.
  static const Color ring = Color(0xFFE11D48);

  /// Chart series.
  static const Color chart1 = Color(0xFFE11D48);

  /// Chart series.
  static const Color chart2 = Color(0xFFFB7185);

  /// Chart series.
  static const Color chart3 = Color(0xFFFE9A00);

  /// Chart series.
  static const Color chart4 = Color(0xFF00BC7D);

  /// Chart series.
  static const Color chart5 = Color(0xFF7A6BFF);

  /// Dashboard sidebar.
  static const Color sidebar = Color(0xFFFDF9F9);

  /// Dashboard sidebar.
  static const Color sidebarForeground = Color(0xFF181212);

  /// Dashboard sidebar.
  static const Color sidebarPrimary = Color(0xFFE11D48);

  /// Dashboard sidebar.
  static const Color sidebarPrimaryForeground = Color(0xFFFFF1F2);

  /// Dashboard sidebar.
  static const Color sidebarAccent = Color(0xFFFFE4E6);

  /// Dashboard sidebar.
  static const Color sidebarAccentForeground = Color(0xFFBE123C);

  /// Dashboard sidebar.
  static const Color sidebarBorder = Color(0xFFF0EBEB);

  /// Dashboard sidebar.
  static const Color sidebarRing = Color(0xFFE11D48);

  /// Brand red on public creator profile pages (gc templates).
  static const Color gcBrand = Color(0xFFE8384F);

  /// Public creator profile pages.
  static const Color gcBrandHover = Color(0xFFD42B42);

  /// Public creator profile pages.
  static const Color gcBrandSoft = Color(0xFFFFE3EA);

  /// Public creator profile pages.
  static const Color gcBrandMuted = Color(0xFFF6C9D2);

  /// Headings on creator profile pages.
  static const Color gcInk = Color(0xFF16161A);

  /// Public creator profile pages.
  static const Color gcInkSoft = Color(0xFF2E2C33);

  /// Public creator profile pages.
  static const Color gcInkMuted = Color(0xFF4A474F);

  /// Public creator profile pages.
  static const Color gcMuted = Color(0xFF5E5A63);

  /// Public creator profile pages.
  static const Color gcMutedSoft = Color(0xFF6B6870);

  /// Public creator profile pages.
  static const Color gcMutedFaint = Color(0xFF8A8A8A);

  /// Public creator profile pages.
  static const Color gcSurface = Color(0xFFF6F4F5);

  /// Public creator profile pages.
  static const Color gcSurfaceAlt = Color(0xFFF1EEF2);

  /// Public creator profile pages.
  static const Color gcLine = Color(0xFFEEECEF);

  /// Public creator profile pages.
  static const Color gcLineSoft = Color(0xFFF0EEF1);

  /// Success marks on creator profile pages.
  static const Color gcSuccess = Color(0xFF16B26B);

  /// Public creator profile pages.
  static const Color gcSuccessSoft = Color(0xFFE9F8F0);

  /// Public creator profile pages.
  static const Color gcSuccessInk = Color(0xFF0E7A46);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintRose = Color(0xFFFFE3EA);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintRoseInk = Color(0xFFC9283F);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintMint = Color(0xFFDDF5E8);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintMintInk = Color(0xFF0E7A46);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintViolet = Color(0xFFEDE4FD);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintVioletInk = Color(0xFF6B34C4);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintSky = Color(0xFFE1EDFD);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintSkyInk = Color(0xFF1F5FC2);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintAmber = Color(0xFFFFEBD6);

  /// Niche category pills on creator profile pages; each -ink sits on its matching tint.
  static const Color gcTintAmberInk = Color(0xFFD9822B);

  /// Defined in globals.css.
  static const Color primaryContainer = Color(0xFFB28CFF);

  /// Defined in globals.css.
  static const Color onPrimaryFixed = Color(0xFF000000);

  /// Defined in globals.css.
  static const Color errorContainer = Color(0xFFA70138);

  /// Marketing CTAs and stickers. Pair with lime-foreground.
  static const Color lime = Color(0xFFC6FF3D);

  /// Defined in globals.css.
  static const Color limeForeground = Color(0xFF181313);

  /// Stickers and marketing fills.
  static const Color pink = Color(0xFFFF5DA2);

  /// Defined in globals.css.
  static const Color pinkForeground = Color(0xFFFFFFFF);

  /// Text accents, checks and signup CTAs.
  static const Color deepPink = Color(0xFFB3123F);

  /// Defined in globals.css.
  static const Color deepPinkForeground = Color(0xFFFFFFFF);

  /// Sticker tone.
  static const Color sky = Color(0xFF62D6FF);

  /// Defined in globals.css.
  static const Color skyForeground = Color(0xFF181313);

  /// Sticker tone.
  static const Color grape = Color(0xFF8B5CF6);

  /// Defined in globals.css.
  static const Color grapeForeground = Color(0xFFFFFFFF);

  /// Pink wash ramp for marketing pages.
  static const Color blush50 = Color(0xFFFFF7F9);

  /// Pink wash ramp for marketing pages.
  static const Color blush100 = Color(0xFFFFEFF4);

  /// Pink wash ramp for marketing pages.
  static const Color blush150 = Color(0xFFFCE3EB);

  /// Pink wash ramp for marketing pages.
  static const Color blush200 = Color(0xFFF9D2DF);

  /// Pink wash ramp for marketing pages.
  static const Color blush300 = Color(0xFFF5AFC6);

  /// Pink wash ramp for marketing pages.
  static const Color blush400 = Color(0xFFFFA8C5);

  /// Pink wash ramp for marketing pages.
  static const Color blush700 = Color(0xFFB3123F);

  /// Brand registration palette.
  static const Color plum50 = Color(0xFFF9F5F7);

  /// Brand registration palette.
  static const Color plum150 = Color(0xFFE8DDE2);

  /// Brand registration palette.
  static const Color plum300 = Color(0xFFC9A9B8);

  /// Brand registration palette.
  static const Color plum500 = Color(0xFFA8798C);

  /// Accent of the brand registration flow.
  static const Color plum700 = Color(0xFF6E2545);

  /// Brand registration palette.
  static const Color ash50 = Color(0xFFF7F6F6);

  /// Brand registration palette.
  static const Color ash150 = Color(0xFFE7E4E4);

  /// Brand registration palette.
  static const Color ash300 = Color(0xFFC7C1C2);
}
