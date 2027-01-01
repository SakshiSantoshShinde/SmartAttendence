class RosterStudent {
  final int studentId;
  final String rollNumber;
  final String barcodeValue;
  final String name;
  final int divisionId;
  final int? batchId;
  final String? batchName;

  RosterStudent({
    required this.studentId,
    required this.rollNumber,
    required this.barcodeValue,
    required this.name,
    required this.divisionId,
    this.batchId,
    this.batchName,
  });

  factory RosterStudent.fromJson(Map<String, dynamic> json) {
    return RosterStudent(
      studentId: (json['studentId'] as num).toInt(),
      rollNumber: json['rollNumber'] as String,
      barcodeValue: json['barcodeValue'] as String,
      name: json['name'] as String,
      divisionId: (json['divisionId'] as num).toInt(),
      batchId: (json['batchId'] as num?)?.toInt(),
      batchName: json['batchName'] as String?,
    );
  }
}

enum ScanOutcomeType { marked, duplicate, wrongClass, unknown }

class ScanFeedback {
  final ScanOutcomeType type;
  final String message;
  final RosterStudent? student;

  ScanFeedback({required this.type, required this.message, this.student});
}

/// Pure, testable attendance state held in memory during scanning and review.
/// Nothing is marked absent on the server until Submit is pressed.
class AttendanceScanSessionState {
  final int targetDivisionId;
  final int? targetBatchId;
  final List<RosterStudent> classRoster;
  final Map<String, RosterStudent> _byBarcode = {};
  final Map<int, String> presentMethods = {}; // studentId -> 'scan' | 'manual'

  AttendanceScanSessionState({
    required this.targetDivisionId,
    this.targetBatchId,
    required this.classRoster,
  }) {
    for (final s in classRoster) {
      _byBarcode[s.barcodeValue.trim().toLowerCase()] = s;
    }
  }

  int get presentCount => presentMethods.length;
  int get absentCount => classRoster.length - presentMethods.length;

  ScanFeedback handleBarcode(String rawCode) {
    final normalized = rawCode.trim().toLowerCase();
    final student = _byBarcode[normalized];
    if (student == null) {
      return ScanFeedback(
        type: ScanOutcomeType.unknown,
        message: 'Unknown barcode or student from another class: $rawCode',
      );
    }

    if (student.divisionId != targetDivisionId ||
        (targetBatchId != null && student.batchId != targetBatchId)) {
      return ScanFeedback(
        type: ScanOutcomeType.wrongClass,
        message: '${student.name} belongs to another division/batch',
        student: student,
      );
    }

    if (presentMethods.containsKey(student.studentId)) {
      return ScanFeedback(
        type: ScanOutcomeType.duplicate,
        message: 'Already scanned: ${student.name} (${student.rollNumber})',
        student: student,
      );
    }

    presentMethods[student.studentId] = 'scan';
    return ScanFeedback(
      type: ScanOutcomeType.marked,
      message: 'Present: ${student.name} (${student.rollNumber})',
      student: student,
    );
  }

  void setManualStatus(int studentId, bool isPresent) {
    if (isPresent) {
      presentMethods.putIfAbsent(studentId, () => 'manual');
    } else {
      presentMethods.remove(studentId);
    }
  }

  void toggleStatus(int studentId, bool isPresent) {
    if (isPresent) {
      presentMethods[studentId] = presentMethods[studentId] ?? 'manual';
    } else {
      presentMethods.remove(studentId);
    }
  }

  List<Map<String, dynamic>> toPresentEntriesPayload() {
    return presentMethods.entries
        .map((e) => {'studentId': e.key, 'method': e.value})
        .toList();
  }
}
