import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:uuid/uuid.dart';
import '../../core/network/api_client.dart';
import '../../core/sync/sync_service.dart';
import '../../shared/widgets/big_action_button.dart';
import '../lectures/lecture_models.dart';
import 'attendance_models.dart';

class ReviewAttendanceScreen extends StatefulWidget {
  final ApiClient api;
  final TodayLecture lecture;
  final String sessionDate;
  final AttendanceScanSessionState scanState;

  const ReviewAttendanceScreen({
    super.key,
    required this.api,
    required this.lecture,
    required this.sessionDate,
    required this.scanState,
  });

  @override
  State<ReviewAttendanceScreen> createState() => _ReviewAttendanceScreenState();
}

class _ReviewAttendanceScreenState extends State<ReviewAttendanceScreen> {
  final String _sessionUuid = const Uuid().v4();
  String _filter = 'all'; // all | present | absent
  bool _submitting = false;
  String? _error;

  Future<void> _submit() async {
    setState(() {
      _submitting = true;
      _error = null;
    });

    final payload = {
      'sessionId': _sessionUuid,
      'assignmentId': widget.lecture.assignmentId,
      'sessionDate': widget.sessionDate,
      'startTime': widget.lecture.startTime,
      'endTime': widget.lecture.endTime,
      'scheduledSlotId': widget.lecture.slotId,
      'replacedSlotId': widget.lecture.replacedSlotId,
      'isExtra': widget.lecture.isExtra,
      'presentEntries': widget.scanState.toPresentEntriesPayload(),
    };

    try {
      await widget.api.dio.post('/attendance/sessions', data: payload);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Attendance submitted successfully.')),
        );
        Navigator.pop(context, true);
      }
    } on DioException catch (e) {
      // Queue offline on connectivity/timeout failures (never queue 4xx validation/auth errors)
      final isNetworkError = e.response == null;
      if (isNetworkError && mounted) {
        await context.read<SyncService>().queueOfflineSession(
              sessionId: _sessionUuid,
              payload: payload,
              label:
                  '${widget.lecture.subjectCode} — ${widget.lecture.divisionBatchLabel}',
              sessionDate: widget.sessionDate,
              presentCount: widget.scanState.presentCount,
              totalCount: widget.scanState.classRoster.length,
            );
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            const SnackBar(
              content: Text('Offline: Attendance saved on phone and queued for sync.'),
            ),
          );
          Navigator.pop(context, true);
        }
      } else if (mounted) {
        setState(() => _error = widget.api.extractError(e));
      }
    } catch (e) {
      if (mounted) setState(() => _error = widget.api.extractError(e));
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final roster = widget.scanState.classRoster;
    final filtered = roster.where((s) {
      final isPresent = widget.scanState.presentMethods.containsKey(s.studentId);
      if (_filter == 'present') return isPresent;
      if (_filter == 'absent') return !isPresent;
      return true;
    }).toList();

    return Scaffold(
      appBar: AppBar(title: const Text('Review Attendance')),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              mainAxisAlignment: MainAxisAlignment.spaceAround,
              children: [
                _CounterPill(
                  label: 'Present',
                  count: widget.scanState.presentCount,
                  color: Colors.green,
                ),
                _CounterPill(
                  label: 'Absent',
                  count: widget.scanState.absentCount,
                  color: Colors.red,
                ),
                _CounterPill(
                  label: 'Total',
                  count: roster.length,
                  color: Colors.blue,
                ),
              ],
            ),
          ),
          SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'all', label: Text('All')),
              ButtonSegment(value: 'present', label: Text('Present')),
              ButtonSegment(value: 'absent', label: Text('Absent')),
            ],
            selected: {_filter},
            onSelectionChanged: (s) => setState(() => _filter = s.first),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.all(12),
              child: Text(_error!, style: const TextStyle(color: Colors.red)),
            ),
          Expanded(
            child: ListView.builder(
              itemCount: filtered.length,
              itemBuilder: (_, i) {
                final student = filtered[i];
                final method = widget.scanState.presentMethods[student.studentId];
                final isPresent = method != null;
                return SwitchListTile(
                  value: isPresent,
                  title: Text('${student.rollNumber} — ${student.name}'),
                  subtitle: Text(
                    isPresent
                        ? 'Present (${method.toUpperCase()})'
                        : 'Will be marked Absent on Submit',
                  ),
                  onChanged: (val) => setState(() {
                    widget.scanState.toggleStatus(student.studentId, val);
                  }),
                );
              },
            ),
          ),
          Padding(
            padding: const EdgeInsets.all(16),
            child: SafeArea(
              top: false,
              child: BigActionButton(
                label: 'Submit Attendance',
                icon: Icons.cloud_upload_rounded,
                loading: _submitting,
                onPressed: _submit,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _CounterPill extends StatelessWidget {
  final String label;
  final int count;
  final MaterialColor color;

  const _CounterPill({
    required this.label,
    required this.count,
    required this.color,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
      decoration: BoxDecoration(
        color: color.shade50,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Column(
        children: [
          Text(
            count.toString(),
            style: TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.bold,
              color: color.shade800,
            ),
          ),
          Text(label, style: TextStyle(color: color.shade800, fontSize: 12)),
        ],
      ),
    );
  }
}
