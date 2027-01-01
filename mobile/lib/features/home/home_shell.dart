import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/sync/sync_service.dart';
import '../admin/admin_hub_screen.dart';
import '../attendance/edit_session_screen.dart';
import '../attendance/scanner_screen.dart';
import '../attendance/sessions_history_screen.dart';
import '../auth/auth_provider.dart';
import '../lectures/lecture_models.dart';
import '../lectures/timetable_provider.dart';
import '../lectures/today_lectures_screen.dart';
import '../reports/reports_screen.dart';
import '../sync/pending_sync_screen.dart';

class HomeShell extends StatefulWidget {
  final ApiClient api;

  const HomeShell({super.key, required this.api});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    final user = auth.user!;
    final hasManagementRole =
        user.isSuperAdmin || user.isHod || user.isCoordinator;

    final tabs = <Widget>[
      TodayLecturesScreen(
        userName: user.name,
        onStartLecture: (lecture) => _handleLectureSelected(context, lecture),
      ),
      SessionsHistoryScreen(api: widget.api),
      ReportsScreen(api: widget.api),
      if (hasManagementRole) AdminHubScreen(api: widget.api, user: user),
    ];

    final navItems = <NavigationDestination>[
      const NavigationDestination(icon: Icon(Icons.qr_code_scanner), label: 'Lectures'),
      const NavigationDestination(icon: Icon(Icons.history_rounded), label: 'Sessions'),
      const NavigationDestination(icon: Icon(Icons.bar_chart_rounded), label: 'Reports'),
      if (hasManagementRole)
        const NavigationDestination(icon: Icon(Icons.admin_panel_settings), label: 'Manage'),
    ];

    final safeIndex = _index >= tabs.length ? 0 : _index;

    return Scaffold(
      appBar: AppBar(
        title: const Text('RIT Smart Attendance'),
        actions: [
          Consumer<SyncService>(
            builder: (context, sync, _) => IconButton(
              tooltip: 'Offline Sync Queue',
              icon: Badge(
                isLabelVisible: sync.pendingCount > 0,
                label: Text('${sync.pendingCount}'),
                child: const Icon(Icons.cloud_sync_outlined),
              ),
              onPressed: () => Navigator.push(
                context,
                MaterialPageRoute(builder: (_) => const PendingSyncScreen()),
              ),
            ),
          ),
          IconButton(
            tooltip: 'Sign Out',
            icon: const Icon(Icons.logout_rounded),
            onPressed: () => auth.logout(),
          ),
        ],
      ),
      body: tabs[safeIndex],
      bottomNavigationBar: NavigationBar(
        selectedIndex: safeIndex,
        onDestinationSelected: (i) => setState(() => _index = i),
        destinations: navItems,
      ),
    );
  }
  Future<void> _handleLectureSelected(
      BuildContext context, TodayLecture lecture) async {
    final timetable = context.read<TimetableProvider>();
    final dateStr =
        timetable.today?.date ?? DateFormat('yyyy-MM-dd').format(DateTime.now());

    if (lecture.sessionStatus == 'submitted' && lecture.sessionId != null) {
      final changed = await Navigator.push<bool>(
        context,
        MaterialPageRoute(
          builder: (_) => EditSessionScreen(
            api: widget.api,
            sessionId: lecture.sessionId!,
          ),
        ),
      );
      if (changed == true && context.mounted) {
        await timetable.loadToday();
      }
      return;
    }

    final submitted = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => ScannerScreen(
          api: widget.api,
          lecture: lecture,
          sessionDate: dateStr,
        ),
      ),
    );
    if (submitted == true && context.mounted) {
      await timetable.loadToday();
    }
  }
}
