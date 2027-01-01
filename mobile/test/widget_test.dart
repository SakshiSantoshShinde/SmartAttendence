import 'package:flutter_test/flutter_test.dart';
import 'package:smart_attendance/features/attendance/attendance_models.dart';
import 'package:smart_attendance/features/lectures/lecture_models.dart';
import 'package:smart_attendance/shared/models/user_model.dart';

void main() {
  test('UserModel supports multiple simultaneous roles', () {
    final user = UserModel.fromJson({
      'id': 1,
      'employeeId': 'EMP201',
      'name': 'Prof. Sneha Patil',
      'email': 'sneha.patil@ritindia.edu',
      'departmentId': 10,
      'status': 'active',
      'roles': ['teacher', 'class_coordinator'],
      'coordinatedDivisions': [
        {
          'id': 5,
          'name': 'A',
          'year': 3,
          'semester': 5,
          'academic_year': '2026-27',
          'department_id': 10,
        }
      ],
    });

    expect(user.isTeacher, isTrue);
    expect(user.isCoordinator, isTrue);
    expect(user.isHod, isFalse);
    expect(user.coordinatedDivisions.length, 1);
  });

  test('TodayTimetableResponse parses current lecture and holiday states', () {
    final resp = TodayTimetableResponse.fromJson({
      'date': '2027-01-04',
      'time': '09:15:00',
      'isHoliday': false,
      'currentLecture': {
        'slotId': 10,
        'assignmentId': 50,
        'divisionId': 3,
        'divisionName': 'A',
        'year': 3,
        'semester': 5,
        'academicYear': '2026-27',
        'departmentId': 1,
        'departmentName': 'Computer Science',
        'departmentCode': 'CSE',
        'batchId': 2,
        'batchName': 'A1',
        'subjectId': 9,
        'subjectCode': 'CS301L',
        'subjectName': 'DBMS Lab',
        'startTime': '09:00:00',
        'endTime': '11:00:00',
        'sessionStatus': 'pending',
      },
      'lectures': [],
    });

    expect(resp.isHoliday, isFalse);
    expect(resp.currentLecture?.divisionBatchLabel, 'CSE Y3 Sem5 Div A (A1)');
    expect(resp.currentLecture?.shortTimeRange, '09:00 - 11:00');
  });

  test('AttendanceScanSessionState counts each student once, tags manual, and warns on unknown barcode', () {
    final state = AttendanceScanSessionState(
      targetDivisionId: 3,
      classRoster: [
        RosterStudent(
          studentId: 1,
          rollNumber: '24CSE001',
          barcodeValue: 'RIT001',
          name: 'Sakshi Shinde',
          divisionId: 3,
        ),
        RosterStudent(
          studentId: 2,
          rollNumber: '24CSE002',
          barcodeValue: 'RIT002',
          name: 'Sanjana Sapkal',
          divisionId: 3,
        ),
      ],
    );

    final first = state.handleBarcode('RIT001');
    expect(first.type, ScanOutcomeType.marked);
    expect(state.presentCount, 1);

    final dup = state.handleBarcode('RIT001');
    expect(dup.type, ScanOutcomeType.duplicate);
    expect(state.presentCount, 1);

    final unknown = state.handleBarcode('UNKNOWN999');
    expect(unknown.type, ScanOutcomeType.unknown);
    expect(state.presentCount, 1);

    state.setManualStatus(2, true);
    expect(state.presentCount, 2);
    expect(state.absentCount, 0);
    expect(state.presentMethods[2], 'manual');
  });
}
