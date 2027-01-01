import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/sync/sync_service.dart';
import '../../shared/widgets/big_action_button.dart';
import '../sync/pending_sync_screen.dart';
import 'change_lecture_sheet.dart';
import 'lecture_models.dart';
import 'timetable_provider.dart';

class TodayLecturesScreen extends StatefulWidget {
  final String userName;
  final void Function(TodayLecture lecture) onStartLecture;

  const TodayLecturesScreen({
    super.key,
    required this.userName,
    required this.onStartLecture,
  });

  @override
  State<TodayLecturesScreen> createState() => _TodayLecturesScreenState();
}

class _TodayLecturesScreenState extends State<TodayLecturesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<TimetableProvider>().loadToday();
    });
  }

  Future<void> _openChangeLecture(TodayLecture? currentLecture) async {
    final provider = context.read<TimetableProvider>();
    await provider.loadChangeOptions();
    if (!mounted) return;

    final chosen = await showModalBottomSheet<TodayLecture>(
      context: context,
      isScrollControlled: true,
      builder: (_) => ChangeLectureSheet(
        ownAssignments: provider.ownAssignments,
        replaceableSlots: provider.replaceableSlots,
        currentScheduledLecture: currentLecture,
      ),
    );
    if (chosen != null) {
      widget.onStartLecture(chosen);
    }
  }

  @override
  Widget build(BuildContext context) {
    final provider = context.watch<TimetableProvider>();
    final sync = context.watch<SyncService>();
    final data = provider.today;
    final theme = Theme.of(context);

    return RefreshIndicator(
      onRefresh: provider.loadToday,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (sync.pendingCount > 0) ...[
            Card(
              color: Colors.orange.shade50,
              child: ListTile(
                leading: Icon(Icons.cloud_upload_outlined, color: Colors.orange.shade900),
                title: Text(
                  '${sync.pendingCount} pending upload(s)',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: const Text('Tap to view or sync queued attendance'),
                trailing: const Icon(Icons.chevron_right),
                onTap: () => Navigator.push(
                  context,
                  MaterialPageRoute(builder: (_) => const PendingSyncScreen()),
                ),
              ),
            ),
            const SizedBox(height: 10),
          ],
          if (provider.usingOfflineCache) ...[
            Card(
              color: Colors.blueGrey.shade50,
              child: const ListTile(
                dense: true,
                leading: Icon(Icons.offline_bolt_outlined),
                title: Text('Offline mode — showing cached timetable'),
              ),
            ),
            const SizedBox(height: 10),
          ],
          Text(
            'Hello, ${widget.userName}',
            style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
          ),
          if (data != null)
            Text(
              'Schedule for ${data.date}',
              style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
            ),
          const SizedBox(height: 16),
          if (provider.loading && data == null)
            const Center(
              child: Padding(
                padding: EdgeInsets.all(32),
                child: CircularProgressIndicator(),
              ),
            )
          else if (provider.error != null && data == null)
            Card(
              color: theme.colorScheme.errorContainer,
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Text(provider.error!),
              ),
            )
          else if (data != null) ...[
            if (data.isHoliday)
              Card(
                color: Colors.amber.shade50,
                child: ListTile(
                  leading: Icon(Icons.event_busy_rounded, color: Colors.amber.shade900),
                  title: const Text('College Holiday', style: TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: Text('${data.holidayName ?? 'Holiday'} — no scheduled lectures today.'),
                ),
              )
            else if (data.currentLecture != null)
              _CurrentLectureCard(
                lecture: data.currentLecture!,
                onConfirm: () => widget.onStartLecture(data.currentLecture!),
              )
            else
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(16),
                  child: Text(
                    'No lecture detected for the current time slot. '
                    'You can tap a lecture below or start an extra/changed lecture.',
                  ),
                ),
              ),
            const SizedBox(height: 14),
            SizedBox(
              height: 52,
              child: OutlinedButton.icon(
                style: OutlinedButton.styleFrom(
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
                ),
                onPressed: () => _openChangeLecture(data.currentLecture),
                icon: const Icon(Icons.swap_horiz_rounded),
                label: const Text(
                  'Change Lecture / Extra Lecture',
                  style: TextStyle(fontSize: 16, fontWeight: FontWeight.w600),
                ),
              ),
            ),
            const SizedBox(height: 22),
            Text(
              "Today's Lectures (${data.lectures.length})",
              style: theme.textTheme.titleMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 8),
            if (data.lectures.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 12),
                child: Text('No scheduled lectures for today.'),
              )
            else
              ...data.lectures.map(
                (lec) => Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                    title: Text(
                      '${lec.subjectCode} — ${lec.subjectName}',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                    subtitle: Text(
                      '${lec.divisionBatchLabel}\n${lec.shortTimeRange}${lec.room != null ? ' • Room ${lec.room}' : ''}',
                    ),
                    isThreeLine: true,
                    trailing: _StatusChip(status: lec.sessionStatus),
                    onTap: lec.sessionStatus == 'replaced'
                        ? null
                        : () => widget.onStartLecture(lec),
                  ),
                ),
              ),
          ],
        ],
      ),
    );
  }
}

class _CurrentLectureCard extends StatelessWidget {
  final TodayLecture lecture;
  final VoidCallback onConfirm;

  const _CurrentLectureCard({required this.lecture, required this.onConfirm});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      color: theme.colorScheme.primaryContainer.withValues(alpha: 0.45),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(
                  'CURRENT LECTURE DETECTED',
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.bold,
                    color: theme.colorScheme.primary,
                  ),
                ),
                _StatusChip(status: lecture.sessionStatus),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              '${lecture.subjectCode} — ${lecture.subjectName}',
              style: theme.textTheme.titleLarge?.copyWith(fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 4),
            Text(lecture.divisionBatchLabel, style: theme.textTheme.bodyLarge),
            const SizedBox(height: 4),
            Text(
              '${lecture.shortTimeRange}${lecture.room != null ? ' • Room ${lecture.room}' : ''}',
              style: TextStyle(color: theme.colorScheme.onSurfaceVariant),
            ),
            const SizedBox(height: 16),
            BigActionButton(
              label: lecture.sessionStatus == 'submitted'
                  ? 'View / Edit Attendance'
                  : 'Confirm & Start Scanning',
              icon: Icons.qr_code_scanner_rounded,
              onPressed: onConfirm,
            ),
          ],
        ),
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  final String status;

  const _StatusChip({required this.status});

  @override
  Widget build(BuildContext context) {
    Color bg = Colors.blue.shade50;
    Color fg = Colors.blue.shade800;
    if (status == 'submitted') {
      bg = Colors.green.shade50;
      fg = Colors.green.shade800;
    } else if (status == 'replaced') {
      bg = Colors.orange.shade50;
      fg = Colors.orange.shade900;
    }
    return Chip(
      backgroundColor: bg,
      label: Text(
        status.toUpperCase(),
        style: TextStyle(color: fg, fontSize: 11, fontWeight: FontWeight.bold),
      ),
    );
  }
}
