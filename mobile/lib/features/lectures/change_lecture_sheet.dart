import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import '../../shared/widgets/big_action_button.dart';
import 'lecture_models.dart';

class ChangeLectureSheet extends StatefulWidget {
  final List<OwnAssignmentOption> ownAssignments;
  final List<ReplaceableSlotOption> replaceableSlots;
  final TodayLecture? currentScheduledLecture;

  const ChangeLectureSheet({
    super.key,
    required this.ownAssignments,
    required this.replaceableSlots,
    this.currentScheduledLecture,
  });

  @override
  State<ChangeLectureSheet> createState() => _ChangeLectureSheetState();
}

class _ChangeLectureSheetState extends State<ChangeLectureSheet> {
  OwnAssignmentOption? _selectedAssignment;
  int? _replacedSlotId;

  @override
  void initState() {
    super.initState();
    if (widget.ownAssignments.isNotEmpty) {
      _selectedAssignment = widget.ownAssignments.first;
    }
    _replacedSlotId = widget.currentScheduledLecture?.slotId;
  }

  @override
  Widget build(BuildContext context) {
    final divSlots = _selectedAssignment == null
        ? <ReplaceableSlotOption>[]
        : widget.replaceableSlots
            .where((s) => s.divisionId == _selectedAssignment!.divisionId)
            .toList();

    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          left: 20,
          right: 20,
          top: 20,
          bottom: 20 + MediaQuery.of(context).viewInsets.bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text(
              'Change or Start Extra Lecture',
              style: TextStyle(fontSize: 20, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 6),
            Text(
              'Select your division and subject actually taught. Weekly timetable remains unchanged.',
              style: TextStyle(color: Colors.grey.shade700),
            ),
            const SizedBox(height: 16),
            if (widget.ownAssignments.isEmpty)
              const Text('No teaching assignments found for your account.')
            else ...[
              DropdownButtonFormField<OwnAssignmentOption>(
                value: _selectedAssignment,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Your Class & Subject',
                  border: OutlineInputBorder(),
                ),
                items: widget.ownAssignments
                    .map(
                      (a) => DropdownMenuItem(
                        value: a,
                        child: Text(
                          '${a.subjectCode} ${a.subjectName} — ${a.divisionLabel}',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    )
                    .toList(),
                onChanged: (val) {
                  setState(() {
                    _selectedAssignment = val;
                    if (_replacedSlotId != null &&
                        !widget.replaceableSlots.any(
                          (s) =>
                              s.slotId == _replacedSlotId &&
                              s.divisionId == val?.divisionId,
                        )) {
                      _replacedSlotId = null;
                    }
                  });
                },
              ),
              const SizedBox(height: 14),
              DropdownButtonFormField<int?>(
                value: divSlots.any((s) => s.slotId == _replacedSlotId)
                    ? _replacedSlotId
                    : null,
                isExpanded: true,
                decoration: const InputDecoration(
                  labelText: 'Replacing Scheduled Slot (Optional)',
                  border: OutlineInputBorder(),
                ),
                items: [
                  const DropdownMenuItem<int?>(
                    value: null,
                    child: Text('None (Extra / Unscheduled Lecture)'),
                  ),
                  ...divSlots.map(
                    (s) => DropdownMenuItem<int?>(
                      value: s.slotId,
                      child: Text(
                        '${s.startTime.substring(0, 5)}-${s.endTime.substring(0, 5)} ${s.subjectCode} (${s.scheduledTeacherName})',
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ),
                ],
                onChanged: (val) => setState(() => _replacedSlotId = val),
              ),
              const SizedBox(height: 20),
              BigActionButton(
                label: 'Confirm Lecture',
                icon: Icons.check_rounded,
                onPressed: _selectedAssignment == null
                    ? null
                    : () {
                        final a = _selectedAssignment!;
                        final now = DateTime.now();
                        final startStr = DateFormat('HH:mm:00').format(now);
                        final endStr = DateFormat('HH:mm:00')
                            .format(now.add(const Duration(hours: 1)));

                        final replacedSlot = divSlots
                            .where((s) => s.slotId == _replacedSlotId)
                            .firstOrNull;

                        Navigator.pop(
                          context,
                          TodayLecture(
                            slotId: null,
                            assignmentId: a.assignmentId,
                            divisionId: a.divisionId,
                            divisionName: a.divisionName,
                            year: a.year,
                            semester: a.semester,
                            academicYear: a.academicYear,
                            departmentId: a.departmentId,
                            departmentName: a.departmentName,
                            departmentCode: a.departmentCode,
                            batchId: a.batchId,
                            batchName: a.batchName,
                            subjectId: a.subjectId,
                            subjectCode: a.subjectCode,
                            subjectName: a.subjectName,
                            startTime: replacedSlot?.startTime ?? startStr,
                            endTime: replacedSlot?.endTime ?? endStr,
                            room: replacedSlot?.room,
                            replacedSlotId: _replacedSlotId,
                            isExtra: _replacedSlotId == null,
                          ),
                        );
                      },
              ),
            ],
          ],
        ),
      ),
    );
  }
}
