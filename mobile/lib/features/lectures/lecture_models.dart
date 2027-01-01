class TodayLecture {
  final int? slotId;
  final int assignmentId;
  final int divisionId;
  final String divisionName;
  final int year;
  final int semester;
  final String academicYear;
  final int departmentId;
  final String departmentName;
  final String departmentCode;
  final int? batchId;
  final String? batchName;
  final int subjectId;
  final String subjectCode;
  final String subjectName;
  final String startTime;
  final String endTime;
  final String? room;
  final String sessionStatus; // pending | submitted | replaced
  final String? sessionId;
  final int? replacedSlotId;
  final bool isExtra;

  TodayLecture({
    this.slotId,
    required this.assignmentId,
    required this.divisionId,
    required this.divisionName,
    required this.year,
    required this.semester,
    required this.academicYear,
    required this.departmentId,
    required this.departmentName,
    required this.departmentCode,
    this.batchId,
    this.batchName,
    required this.subjectId,
    required this.subjectCode,
    required this.subjectName,
    required this.startTime,
    required this.endTime,
    this.room,
    this.sessionStatus = 'pending',
    this.sessionId,
    this.replacedSlotId,
    this.isExtra = false,
  });

  String get divisionBatchLabel {
    final base = '$departmentCode Y$year Sem$semester Div $divisionName';
    return batchName != null && batchName!.isNotEmpty ? '$base ($batchName)' : base;
  }

  String get shortTimeRange {
    final s = startTime.length >= 5 ? startTime.substring(0, 5) : startTime;
    final e = endTime.length >= 5 ? endTime.substring(0, 5) : endTime;
    return '$s - $e';
  }

  factory TodayLecture.fromJson(Map<String, dynamic> json) {
    return TodayLecture(
      slotId: (json['slotId'] as num?)?.toInt(),
      assignmentId: (json['assignmentId'] as num).toInt(),
      divisionId: (json['divisionId'] as num).toInt(),
      divisionName: json['divisionName'] as String,
      year: (json['year'] as num).toInt(),
      semester: (json['semester'] as num).toInt(),
      academicYear: json['academicYear'] as String,
      departmentId: (json['departmentId'] as num).toInt(),
      departmentName: json['departmentName'] as String,
      departmentCode: json['departmentCode'] as String,
      batchId: (json['batchId'] as num?)?.toInt(),
      batchName: json['batchName'] as String?,
      subjectId: (json['subjectId'] as num).toInt(),
      subjectCode: json['subjectCode'] as String,
      subjectName: json['subjectName'] as String,
      startTime: json['startTime'] as String,
      endTime: json['endTime'] as String,
      room: json['room'] as String?,
      sessionStatus: json['sessionStatus'] as String? ?? 'pending',
      sessionId: json['sessionId'] as String?,
      replacedSlotId: (json['replacedSlotId'] as num?)?.toInt(),
      isExtra: json['isExtra'] as bool? ?? false,
    );
  }
}

class TodayTimetableResponse {
  final String date;
  final String time;
  final bool isHoliday;
  final String? holidayName;
  final TodayLecture? currentLecture;
  final List<TodayLecture> lectures;

  TodayTimetableResponse({
    required this.date,
    required this.time,
    required this.isHoliday,
    this.holidayName,
    this.currentLecture,
    required this.lectures,
  });

  factory TodayTimetableResponse.fromJson(Map<String, dynamic> json) {
    return TodayTimetableResponse(
      date: json['date'] as String,
      time: json['time'] as String,
      isHoliday: json['isHoliday'] as bool? ?? false,
      holidayName: json['holidayName'] as String?,
      currentLecture: json['currentLecture'] != null
          ? TodayLecture.fromJson(json['currentLecture'] as Map<String, dynamic>)
          : null,
      lectures: (json['lectures'] as List<dynamic>? ?? [])
          .map((e) => TodayLecture.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }
}

class OwnAssignmentOption {
  final int assignmentId;
  final int divisionId;
  final String divisionName;
  final int year;
  final int semester;
  final String academicYear;
  final int departmentId;
  final String departmentName;
  final String departmentCode;
  final int? batchId;
  final String? batchName;
  final int subjectId;
  final String subjectCode;
  final String subjectName;

  OwnAssignmentOption({
    required this.assignmentId,
    required this.divisionId,
    required this.divisionName,
    required this.year,
    required this.semester,
    required this.academicYear,
    required this.departmentId,
    required this.departmentName,
    required this.departmentCode,
    this.batchId,
    this.batchName,
    required this.subjectId,
    required this.subjectCode,
    required this.subjectName,
  });

  String get divisionLabel {
    final base = '$departmentCode Y$year Sem$semester Div $divisionName';
    return batchName != null && batchName!.isNotEmpty ? '$base ($batchName)' : base;
  }

  factory OwnAssignmentOption.fromJson(Map<String, dynamic> json) {
    return OwnAssignmentOption(
      assignmentId: (json['assignmentId'] as num).toInt(),
      divisionId: (json['divisionId'] as num).toInt(),
      divisionName: json['divisionName'] as String,
      year: (json['year'] as num).toInt(),
      semester: (json['semester'] as num).toInt(),
      academicYear: json['academicYear'] as String,
      departmentId: (json['departmentId'] as num).toInt(),
      departmentName: json['departmentName'] as String,
      departmentCode: json['departmentCode'] as String,
      batchId: (json['batchId'] as num?)?.toInt(),
      batchName: json['batchName'] as String?,
      subjectId: (json['subjectId'] as num).toInt(),
      subjectCode: json['subjectCode'] as String,
      subjectName: json['subjectName'] as String,
    );
  }
}

class ReplaceableSlotOption {
  final int slotId;
  final int divisionId;
  final int? batchId;
  final String? batchName;
  final String startTime;
  final String endTime;
  final String? room;
  final String subjectCode;
  final String subjectName;
  final String scheduledTeacherName;

  ReplaceableSlotOption({
    required this.slotId,
    required this.divisionId,
    this.batchId,
    this.batchName,
    required this.startTime,
    required this.endTime,
    this.room,
    required this.subjectCode,
    required this.subjectName,
    required this.scheduledTeacherName,
  });

  factory ReplaceableSlotOption.fromJson(Map<String, dynamic> json) {
    return ReplaceableSlotOption(
      slotId: (json['slotId'] as num).toInt(),
      divisionId: (json['divisionId'] as num).toInt(),
      batchId: (json['batchId'] as num?)?.toInt(),
      batchName: json['batchName'] as String?,
      startTime: json['startTime'] as String,
      endTime: json['endTime'] as String,
      room: json['room'] as String?,
      subjectCode: json['subjectCode'] as String,
      subjectName: json['subjectName'] as String,
      scheduledTeacherName: json['scheduledTeacherName'] as String,
    );
  }
}
