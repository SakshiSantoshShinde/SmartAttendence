import 'dart:convert';
import 'package:intl/intl.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';
import '../../features/attendance/attendance_models.dart';
import '../../features/lectures/lecture_models.dart';

class PendingSessionRecord {
  final String sessionId;
  final Map<String, dynamic> payload;
  final String label;
  final String sessionDate;
  final int presentCount;
  final int totalCount;
  final String status; // pending | failed
  final String? errorMessage;
  final int retryCount;
  final String createdAt;

  PendingSessionRecord({
    required this.sessionId,
    required this.payload,
    required this.label,
    required this.sessionDate,
    required this.presentCount,
    required this.totalCount,
    required this.status,
    this.errorMessage,
    required this.retryCount,
    required this.createdAt,
  });

  factory PendingSessionRecord.fromRow(Map<String, dynamic> row) {
    return PendingSessionRecord(
      sessionId: row['session_id'] as String,
      payload: jsonDecode(row['payload_json'] as String) as Map<String, dynamic>,
      label: row['label'] as String,
      sessionDate: row['session_date'] as String,
      presentCount: (row['present_count'] as num).toInt(),
      totalCount: (row['total_count'] as num).toInt(),
      status: row['status'] as String,
      errorMessage: row['error_message'] as String?,
      retryCount: (row['retry_count'] as num).toInt(),
      createdAt: row['created_at'] as String,
    );
  }
}

class LocalDbService {
  Database? _db;

  Future<Database> get database async {
    if (_db != null) return _db!;
    final dbPath = await getDatabasesPath();
    final fullPath = p.join(dbPath, 'smart_attendance_offline.db');
    _db = await openDatabase(
      fullPath,
      version: 1,
      onCreate: (db, _version) async {
        await db.execute('''
          CREATE TABLE cached_holidays (
            holiday_date TEXT PRIMARY KEY,
            name TEXT NOT NULL
          );
        ''');
        await db.execute('''
          CREATE TABLE cached_assignments (
            assignment_id INTEGER PRIMARY KEY,
            division_id INTEGER NOT NULL,
            division_name TEXT NOT NULL,
            year INTEGER NOT NULL,
            semester INTEGER NOT NULL,
            academic_year TEXT NOT NULL,
            department_id INTEGER NOT NULL,
            department_name TEXT NOT NULL,
            department_code TEXT NOT NULL,
            batch_id INTEGER,
            batch_name TEXT,
            subject_id INTEGER NOT NULL,
            subject_code TEXT NOT NULL,
            subject_name TEXT NOT NULL
          );
        ''');
        await db.execute('''
          CREATE TABLE cached_timetable_slots (
            slot_id INTEGER PRIMARY KEY,
            assignment_id INTEGER NOT NULL,
            day_of_week INTEGER NOT NULL,
            start_time TEXT NOT NULL,
            end_time TEXT NOT NULL,
            room TEXT,
            valid_from TEXT NOT NULL,
            valid_to TEXT
          );
        ''');
        await db.execute('''
          CREATE TABLE cached_students (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            student_id INTEGER NOT NULL,
            roll_number TEXT NOT NULL,
            barcode_value TEXT NOT NULL,
            name TEXT NOT NULL,
            division_id INTEGER NOT NULL,
            batch_id INTEGER,
            batch_name TEXT
          );
        ''');
        await db.execute(
          'CREATE INDEX idx_cached_students_div ON cached_students(division_id, batch_id);',
        );
        await db.execute('''
          CREATE TABLE pending_sessions (
            session_id TEXT PRIMARY KEY,
            payload_json TEXT NOT NULL,
            label TEXT NOT NULL,
            session_date TEXT NOT NULL,
            present_count INTEGER NOT NULL,
            total_count INTEGER NOT NULL,
            status TEXT NOT NULL,
            error_message TEXT,
            retry_count INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
          );
        ''');
        await db.execute('''
          CREATE TABLE sync_meta (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
          );
        ''');
      },
    );
    return _db!;
  }

  Future<void> saveSyncBundle(Map<String, dynamic> bundle) async {
    final db = await database;
    await db.transaction((txn) async {
      await txn.delete('cached_holidays');
      await txn.delete('cached_assignments');
      await txn.delete('cached_timetable_slots');
      await txn.delete('cached_students');

      for (final h in (bundle['holidays'] as List<dynamic>? ?? [])) {
        final m = h as Map<String, dynamic>;
        await txn.insert('cached_holidays', {
          'holiday_date': m['holidayDate'],
          'name': m['name'],
        });
      }

      for (final a in (bundle['assignments'] as List<dynamic>? ?? [])) {
        final m = a as Map<String, dynamic>;
        await txn.insert('cached_assignments', {
          'assignment_id': m['assignmentId'],
          'division_id': m['divisionId'],
          'division_name': m['divisionName'],
          'year': m['year'],
          'semester': m['semester'],
          'academic_year': m['academicYear'],
          'department_id': m['departmentId'],
          'department_name': m['departmentName'],
          'department_code': m['departmentCode'],
          'batch_id': m['batchId'],
          'batch_name': m['batchName'],
          'subject_id': m['subjectId'],
          'subject_code': m['subjectCode'],
          'subject_name': m['subjectName'],
        });
      }

      for (final s in (bundle['timetableSlots'] as List<dynamic>? ?? [])) {
        final m = s as Map<String, dynamic>;
        await txn.insert('cached_timetable_slots', {
          'slot_id': m['slotId'],
          'assignment_id': m['assignmentId'],
          'day_of_week': m['dayOfWeek'],
          'start_time': m['startTime'],
          'end_time': m['endTime'],
          'room': m['room'],
          'valid_from': m['validFrom'],
          'valid_to': m['validTo'],
        });
      }

      for (final st in (bundle['students'] as List<dynamic>? ?? [])) {
        final m = st as Map<String, dynamic>;
        await txn.insert('cached_students', {
          'student_id': m['studentId'],
          'roll_number': m['rollNumber'],
          'barcode_value': m['barcodeValue'],
          'name': m['name'],
          'division_id': m['divisionId'],
          'batch_id': m['batchId'],
          'batch_name': m['batchName'],
        });
      }

      await txn.insert(
        'sync_meta',
        {
          'key': 'last_synced_at',
          'value': bundle['syncedAt']?.toString() ?? DateTime.now().toIso8601String(),
        },
        conflictAlgorithm: ConflictAlgorithm.replace,
      );
    });
  }

  Future<String?> getLastSyncedAt() async {
    final db = await database;
    final rows = await db.query(
      'sync_meta',
      where: 'key = ?',
      whereArgs: ['last_synced_at'],
    );
    return rows.isEmpty ? null : rows.first['value'] as String;
  }

  Future<List<RosterStudent>> getCachedRoster(int divisionId, int? batchId) async {
    final db = await database;
    final rows = await db.query(
      'cached_students',
      where: batchId != null ? 'division_id = ? AND batch_id = ?' : 'division_id = ?',
      whereArgs: batchId != null ? [divisionId, batchId] : [divisionId],
      orderBy: 'roll_number ASC',
    );
    return rows
        .map(
          (r) => RosterStudent(
            studentId: (r['student_id'] as num).toInt(),
            rollNumber: r['roll_number'] as String,
            barcodeValue: r['barcode_value'] as String,
            name: r['name'] as String,
            divisionId: (r['division_id'] as num).toInt(),
            batchId: (r['batch_id'] as num?)?.toInt(),
            batchName: r['batch_name'] as String?,
          ),
        )
        .toList();
  }

  Future<List<OwnAssignmentOption>> getCachedOwnAssignments() async {
    final db = await database;
    final rows = await db.query('cached_assignments');
    return rows
        .map(
          (r) => OwnAssignmentOption(
            assignmentId: (r['assignment_id'] as num).toInt(),
            divisionId: (r['division_id'] as num).toInt(),
            divisionName: r['division_name'] as String,
            year: (r['year'] as num).toInt(),
            semester: (r['semester'] as num).toInt(),
            academicYear: r['academic_year'] as String,
            departmentId: (r['department_id'] as num).toInt(),
            departmentName: r['department_name'] as String,
            departmentCode: r['department_code'] as String,
            batchId: (r['batch_id'] as num?)?.toInt(),
            batchName: r['batch_name'] as String?,
            subjectId: (r['subject_id'] as num).toInt(),
            subjectCode: r['subject_code'] as String,
            subjectName: r['subject_name'] as String,
          ),
        )
        .toList();
  }

  Future<TodayTimetableResponse> getCachedTodaySchedule(DateTime now) async {
    final db = await database;
    final dateStr = DateFormat('yyyy-MM-dd').format(now);
    final timeStr = DateFormat('HH:mm:ss').format(now);
    final dayOfWeek = now.weekday; // 1=Mon..7=Sun

    final holidayRows = await db.query(
      'cached_holidays',
      where: 'holiday_date = ?',
      whereArgs: [dateStr],
    );
    if (holidayRows.isNotEmpty) {
      return TodayTimetableResponse(
        date: dateStr,
        time: timeStr,
        isHoliday: true,
        holidayName: holidayRows.first['name'] as String?,
        currentLecture: null,
        lectures: [],
      );
    }

    final rows = await db.rawQuery('''
      SELECT ts.*, ca.*
      FROM cached_timetable_slots ts
      JOIN cached_assignments ca ON ca.assignment_id = ts.assignment_id
      WHERE ts.day_of_week = ?
        AND ts.valid_from <= ?
        AND (ts.valid_to IS NULL OR ts.valid_to >= ?)
      ORDER BY ts.start_time
    ''', [dayOfWeek, dateStr, dateStr]);

    final pendingRows = await db.query(
      'pending_sessions',
      where: 'session_date = ?',
      whereArgs: [dateStr],
    );
    final queuedSlotIds = <int>{};
    for (final p in pendingRows) {
      final payload = jsonDecode(p['payload_json'] as String) as Map<String, dynamic>;
      if (payload['scheduledSlotId'] != null) {
        queuedSlotIds.add((payload['scheduledSlotId'] as num).toInt());
      }
      if (payload['replacedSlotId'] != null) {
        queuedSlotIds.add((payload['replacedSlotId'] as num).toInt());
      }
    }

    final lectures = rows.map((r) {
      final slotId = (r['slot_id'] as num).toInt();
      return TodayLecture(
        slotId: slotId,
        assignmentId: (r['assignment_id'] as num).toInt(),
        divisionId: (r['division_id'] as num).toInt(),
        divisionName: r['division_name'] as String,
        year: (r['year'] as num).toInt(),
        semester: (r['semester'] as num).toInt(),
        academicYear: r['academic_year'] as String,
        departmentId: (r['department_id'] as num).toInt(),
        departmentName: r['department_name'] as String,
        departmentCode: r['department_code'] as String,
        batchId: (r['batch_id'] as num?)?.toInt(),
        batchName: r['batch_name'] as String?,
        subjectId: (r['subject_id'] as num).toInt(),
        subjectCode: r['subject_code'] as String,
        subjectName: r['subject_name'] as String,
        startTime: r['start_time'] as String,
        endTime: r['end_time'] as String,
        room: r['room'] as String?,
        sessionStatus: queuedSlotIds.contains(slotId) ? 'submitted' : 'pending',
      );
    }).toList();

    final current = lectures.where((l) {
      return l.startTime.compareTo(timeStr) <= 0 &&
          timeStr.compareTo(l.endTime) <= 0;
    }).firstOrNull;

    return TodayTimetableResponse(
      date: dateStr,
      time: timeStr,
      isHoliday: false,
      currentLecture: current,
      lectures: lectures,
    );
  }

  Future<void> enqueuePendingSession({
    required String sessionId,
    required Map<String, dynamic> payload,
    required String label,
    required String sessionDate,
    required int presentCount,
    required int totalCount,
  }) async {
    final db = await database;
    await db.insert(
      'pending_sessions',
      {
        'session_id': sessionId,
        'payload_json': jsonEncode(payload),
        'label': label,
        'session_date': sessionDate,
        'present_count': presentCount,
        'total_count': totalCount,
        'status': 'pending',
        'error_message': null,
        'retry_count': 0,
        'created_at': DateTime.now().toIso8601String(),
      },
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  Future<List<PendingSessionRecord>> getPendingSessions() async {
    final db = await database;
    final rows = await db.query(
      'pending_sessions',
      orderBy: 'created_at ASC',
    );
    return rows.map(PendingSessionRecord.fromRow).toList();
  }

  Future<void> deletePendingSession(String sessionId) async {
    final db = await database;
    await db.delete(
      'pending_sessions',
      where: 'session_id = ?',
      whereArgs: [sessionId],
    );
  }

  Future<void> markPendingSessionFailed(String sessionId, String error) async {
    final db = await database;
    await db.rawUpdate(
      '''UPDATE pending_sessions
         SET status = 'failed', error_message = ?, retry_count = retry_count + 1
         WHERE session_id = ?''',
      [error, sessionId],
    );
  }

  Future<void> clearCacheOnLogout() async {
    final db = await database;
    await db.delete('cached_holidays');
    await db.delete('cached_assignments');
    await db.delete('cached_timetable_slots');
    await db.delete('cached_students');
    await db.delete('sync_meta');
  }
}
