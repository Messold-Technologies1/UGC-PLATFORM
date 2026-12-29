import 'package:flutter/widgets.dart';

/// Spacing and radii, on the 4pt grid the web client uses (Tailwind's scale).
abstract final class GcSpacing {
  static const double xs = 4;
  static const double sm = 8;
  static const double md = 12;
  static const double lg = 16;
  static const double xl = 24;
  static const double xxl = 32;
  static const double xxxl = 48;

  /// Horizontal page padding. The design canvas lays screens out at 393pt
  /// wide with 16pt gutters.
  static const EdgeInsets page = EdgeInsets.symmetric(horizontal: lg);
}

/// Corner radii. `--radius` in the web client is 0.625rem = 10px, with the
/// usual Tailwind steps either side of it.
abstract final class GcRadius {
  static const Radius sm = Radius.circular(6);
  static const Radius md = Radius.circular(10);
  static const Radius lg = Radius.circular(14);
  static const Radius pill = Radius.circular(999);

  static const BorderRadius allSm = BorderRadius.all(sm);
  static const BorderRadius allMd = BorderRadius.all(md);
  static const BorderRadius allLg = BorderRadius.all(lg);
  static const BorderRadius allPill = BorderRadius.all(pill);
}
