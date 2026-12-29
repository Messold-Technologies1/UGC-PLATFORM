import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/network/api_exception.dart';
import '../../auth/application/auth_controller.dart';
import '../data/creators_api.dart';
import '../domain/creator_summary.dart';

final creatorsApiProvider = FutureProvider<CreatorsApi>((ref) async {
  return CreatorsApi(await ref.watch(apiClientProvider.future));
});

/// Filters applied to the discovery list. Changing any of these resets paging.
class BrowseFilters {
  const BrowseFilters({
    this.city,
    this.gender,
    this.contentCategory = const [],
  });

  final String? city;
  final String? gender;
  final List<String> contentCategory;

  BrowseFilters copyWith({
    String? city,
    String? gender,
    List<String>? contentCategory,
    bool clearCity = false,
    bool clearGender = false,
  }) => BrowseFilters(
    city: clearCity ? null : (city ?? this.city),
    gender: clearGender ? null : (gender ?? this.gender),
    contentCategory: contentCategory ?? this.contentCategory,
  );
}

class BrowseState {
  const BrowseState({
    this.creators = const [],
    this.filters = const BrowseFilters(),
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasMore = true,
    this.error,
    this.page = 0,
  });

  final List<CreatorSummary> creators;
  final BrowseFilters filters;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasMore;
  final String? error;
  final int page;

  bool get isEmpty => !isLoading && error == null && creators.isEmpty;

  BrowseState copyWith({
    List<CreatorSummary>? creators,
    BrowseFilters? filters,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasMore,
    String? error,
    bool clearError = false,
    int? page,
  }) => BrowseState(
    creators: creators ?? this.creators,
    filters: filters ?? this.filters,
    isLoading: isLoading ?? this.isLoading,
    isLoadingMore: isLoadingMore ?? this.isLoadingMore,
    hasMore: hasMore ?? this.hasMore,
    error: clearError ? null : (error ?? this.error),
    page: page ?? this.page,
  );
}

final browseControllerProvider =
    NotifierProvider<BrowseController, BrowseState>(BrowseController.new);

/// Paginated creator discovery, the brand side's home screen.
class BrowseController extends Notifier<BrowseState> {
  static const _pageSize = 20;

  @override
  BrowseState build() {
    Future.microtask(refresh);
    return const BrowseState(isLoading: true);
  }

  Future<void> refresh() async {
    state = state.copyWith(isLoading: true, clearError: true);
    try {
      final result = await _fetch(1);
      state = state.copyWith(
        creators: result.items,
        page: 1,
        hasMore: result.hasMore,
        isLoading: false,
      );
    } on ApiException catch (e) {
      state = state.copyWith(isLoading: false, error: e.message);
    } catch (_) {
      state = state.copyWith(
        isLoading: false,
        error: 'Could not load creators. Please try again.',
      );
    }
  }

  /// Appends the next page. Guarded so a fast scroll cannot fire twice, and
  /// a failure here leaves the list that is already on screen intact.
  Future<void> loadMore() async {
    if (state.isLoadingMore || !state.hasMore || state.isLoading) return;

    state = state.copyWith(isLoadingMore: true);
    try {
      final result = await _fetch(state.page + 1);
      state = state.copyWith(
        creators: [...state.creators, ...result.items],
        page: result.page,
        hasMore: result.hasMore,
        isLoadingMore: false,
      );
    } on ApiException catch (e) {
      state = state.copyWith(isLoadingMore: false, error: e.message);
    } catch (_) {
      state = state.copyWith(isLoadingMore: false, hasMore: false);
    }
  }

  void applyFilters(BrowseFilters filters) {
    state = state.copyWith(filters: filters);
    refresh();
  }

  Future<Paginated<CreatorSummary>> _fetch(int page) async {
    final f = state.filters;
    final api = await ref.read(creatorsApiProvider.future);
    return api.list(
      page: page,
      limit: _pageSize,
      city: f.city,
      gender: f.gender,
      contentCategory: f.contentCategory,
    );
  }
}
