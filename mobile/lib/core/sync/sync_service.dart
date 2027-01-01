import 'dart:async';
import 'package:connectivity_plus/connectivity_plus.dart';
import 'package:flutter/foundation.dart';
import '../network/api_client.dart';
import '../storage/local_db_service.dart';

class SyncService extends ChangeNotifier {
  final ApiClient _api;
  final LocalDbService _localDb;

  StreamSubscription<List<ConnectivityResult>>? _connSub;
  List<PendingSessionRecord> _pendingSessions = [];
  String? _lastSyncedAt;
  bool _syncing = false;
  bool _refreshingBundle = false;
  String? _lastSyncError;

  SyncService(this._api, this._localDb);

  List<PendingSessionRecord> get pendingSessions => _pendingSessions;
  int get pendingCount => _pendingSessions.length;
  bool get isSyncing => _syncing;
  bool get isRefreshingBundle => _refreshingBundle;
  String? get lastSyncedAt => _lastSyncedAt;
  String? get lastSyncError => _lastSyncError;

  Future<void> init() async {
    await reloadQueueState();
    _connSub?.cancel();
    _connSub = Connectivity().onConnectivityChanged.listen((results) {
      final hasNetwork = results.any((r) => r != ConnectivityResult.none);
      if (hasNetwork && _pendingSessions.isNotEmpty) {
        syncNow();
      }
    });
  }

  @override
  void dispose() {
    _connSub?.cancel();
    super.dispose();
  }

  Future<void> reloadQueueState() async {
    _pendingSessions = await _localDb.getPendingSessions();
    _lastSyncedAt = await _localDb.getLastSyncedAt();
    notifyListeners();
  }

  Future<bool> refreshOfflineBundle() async {
    if (_refreshingBundle) return false;
    _refreshingBundle = true;
    notifyListeners();
    try {
      final resp = await _api.dio.get('/sync/bundle');
      await _localDb.saveSyncBundle(resp.data as Map<String, dynamic>);
      _lastSyncedAt = await _localDb.getLastSyncedAt();
      _lastSyncError = null;
      return true;
    } catch (e) {
      _lastSyncError = _api.extractError(e);
      return false;
    } finally {
      _refreshingBundle = false;
      notifyListeners();
    }
  }

  Future<void> queueOfflineSession({
    required String sessionId,
    required Map<String, dynamic> payload,
    required String label,
    required String sessionDate,
    required int presentCount,
    required int totalCount,
  }) async {
    await _localDb.enqueuePendingSession(
      sessionId: sessionId,
      payload: payload,
      label: label,
      sessionDate: sessionDate,
      presentCount: presentCount,
      totalCount: totalCount,
    );
    await reloadQueueState();
  }

  Future<int> syncNow() async {
    if (_syncing) return 0;
    await reloadQueueState();
    if (_pendingSessions.isEmpty) return 0;

    _syncing = true;
    _lastSyncError = null;
    notifyListeners();

    int syncedCount = 0;
    try {
      final sessionsPayload = _pendingSessions.map((p) => p.payload).toList();
      final resp = await _api.dio.post(
        '/sync/sessions',
        data: {'sessions': sessionsPayload},
      );
      final results = (resp.data['results'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>();

      for (final res in results) {
        final sid = res['sessionId'] as String;
        final status = res['status'] as String;
        if (status == 'synced' || status == 'deduplicated') {
          await _localDb.deletePendingSession(sid);
          syncedCount += 1;
        } else {
          await _localDb.markPendingSessionFailed(
            sid,
            res['error']?.toString() ?? 'Upload failed',
          );
        }
      }
    } catch (e) {
      _lastSyncError = _api.extractError(e);
    } finally {
      _syncing = false;
      await reloadQueueState();
    }
    return syncedCount;
  }
}
