import 'package:flutter/foundation.dart';
import 'package:intl/intl.dart';
import '../../core/network/api_client.dart';
import '../../core/storage/local_db_service.dart';
import '../../core/sync/sync_service.dart';
import 'lecture_models.dart';

class TimetableProvider extends ChangeNotifier {
  final ApiClient _api;
  final LocalDbService _localDb;
  final SyncService _syncService;

  TodayTimetableResponse? _today;
  List<OwnAssignmentOption> _ownAssignments = [];
  List<ReplaceableSlotOption> _replaceableSlots = [];
  bool _loading = false;
  bool _usingOfflineCache = false;
  String? _error;

  TimetableProvider(this._api, this._localDb, this._syncService);

  TodayTimetableResponse? get today => _today;
  List<OwnAssignmentOption> get ownAssignments => _ownAssignments;
  List<ReplaceableSlotOption> get replaceableSlots => _replaceableSlots;
  bool get loading => _loading;
  bool get usingOfflineCache => _usingOfflineCache;
  String? get error => _error;

  Future<void> loadToday() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final now = DateTime.now();
      final dateStr = DateFormat('yyyy-MM-dd').format(now);
      final timeStr = DateFormat('HH:mm:ss').format(now);
      final resp = await _api.dio.get(
        '/timetable/today',
        queryParameters: {'date': dateStr, 'time': timeStr},
      );
      _today = TodayTimetableResponse.fromJson(resp.data as Map<String, dynamic>);
      _usingOfflineCache = false;
      // Refresh offline cache in background when online
      _syncService.refreshOfflineBundle();
    } catch (e) {
      // Fallback to sqflite cached timetable when offline
      try {
        _today = await _localDb.getCachedTodaySchedule(DateTime.now());
        _usingOfflineCache = true;
        _error = null;
      } catch (_) {
        _error = _api.extractError(e);
      }
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<void> loadChangeOptions() async {
    try {
      final now = DateTime.now();
      final dateStr = DateFormat('yyyy-MM-dd').format(now);
      final resp = await _api.dio.get(
        '/timetable/change-options',
        queryParameters: {'date': dateStr},
      );
      final data = resp.data as Map<String, dynamic>;
      _ownAssignments = (data['ownAssignments'] as List<dynamic>? ?? [])
          .map((e) => OwnAssignmentOption.fromJson(e as Map<String, dynamic>))
          .toList();
      _replaceableSlots = (data['replaceableSlots'] as List<dynamic>? ?? [])
          .map((e) => ReplaceableSlotOption.fromJson(e as Map<String, dynamic>))
          .toList();
    } catch (_) {
      _ownAssignments = await _localDb.getCachedOwnAssignments();
      _replaceableSlots = [];
    }
    notifyListeners();
  }
}
