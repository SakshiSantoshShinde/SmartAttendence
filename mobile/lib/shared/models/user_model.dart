class CoordinatedDivision {
  final int id;
  final String name;
  final int year;
  final int semester;
  final String academicYear;
  final int departmentId;

  CoordinatedDivision({
    required this.id,
    required this.name,
    required this.year,
    required this.semester,
    required this.academicYear,
    required this.departmentId,
  });

  factory CoordinatedDivision.fromJson(Map<String, dynamic> json) {
    return CoordinatedDivision(
      id: (json['id'] as num).toInt(),
      name: json['name'] as String,
      year: (json['year'] as num).toInt(),
      semester: (json['semester'] as num).toInt(),
      academicYear: json['academic_year'] as String,
      departmentId: (json['department_id'] as num).toInt(),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'name': name,
        'year': year,
        'semester': semester,
        'academic_year': academicYear,
        'department_id': departmentId,
      };
}

class UserModel {
  final int id;
  final String employeeId;
  final String name;
  final String email;
  final int? departmentId;
  final String? departmentName;
  final String? programmeName;
  final String status;
  final List<String> roles;
  final List<CoordinatedDivision> coordinatedDivisions;

  UserModel({
    required this.id,
    required this.employeeId,
    required this.name,
    required this.email,
    this.departmentId,
    this.departmentName,
    this.programmeName,
    required this.status,
    required this.roles,
    required this.coordinatedDivisions,
  });

  bool get isSuperAdmin => roles.contains('super_admin');
  bool get isHod => roles.contains('hod');
  bool get isCoordinator => roles.contains('class_coordinator');
  bool get isTeacher => roles.contains('teacher');

  factory UserModel.fromJson(Map<String, dynamic> json) {
    return UserModel(
      id: (json['id'] as num).toInt(),
      employeeId: json['employeeId'] as String,
      name: json['name'] as String,
      email: json['email'] as String,
      departmentId: (json['departmentId'] as num?)?.toInt(),
      departmentName: json['departmentName'] as String?,
      programmeName: json['programmeName'] as String?,
      status: json['status'] as String? ?? 'active',
      roles: (json['roles'] as List<dynamic>? ?? []).map((e) => e.toString()).toList(),
      coordinatedDivisions: (json['coordinatedDivisions'] as List<dynamic>? ?? [])
          .map((e) => CoordinatedDivision.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Map<String, dynamic> toJson() => {
        'id': id,
        'employeeId': employeeId,
        'name': name,
        'email': email,
        'departmentId': departmentId,
        'departmentName': departmentName,
        'programmeName': programmeName,
        'status': status,
        'roles': roles,
        'coordinatedDivisions': coordinatedDivisions.map((d) => d.toJson()).toList(),
      };
}
