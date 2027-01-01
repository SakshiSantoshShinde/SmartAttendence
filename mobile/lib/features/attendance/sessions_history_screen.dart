import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import 'edit_session_screen.dart';

class SessionsHistoryScreen extends StatefulWidget {
  final ApiClient api;

  const SessionsHistoryScreen({super.key, required this.api});

  @override
  State<SessionsHistoryScreen> createState() => _SessionsHistoryScreenState();
}

class _SessionsHistoryScreenState extends State<SessionsHistoryScreen> {
  List<Map<String, dynamic>> _sessions = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final resp = await widget.api.dio.get('/attendance/sessions');
      setState(() {
        _sessions = (resp.data['sessions'] as List<dynamic>)
            .cast<Map<String, dynamic>>();
      });
    } catch (e) {
      setState(() => _error = widget.api.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading && _sessions.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }
    if (_error != null && _sessions.isEmpty) {
      return Center(child: Text(_error!));
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: _sessions.isEmpty
          ? ListView(
              children: const [
                Padding(
                  padding: EdgeInsets.all(32),
                  child: Center(child: Text('No submitted attendance sessions yet.')),
                ),
              ],
            )
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _sessions.length,
              itemBuilder: (_, i) {
                final s = _sessions[i];
                final batch = s['batch_name'] != null ? ' (${s['batch_name']})' : '';
                return Card(
                  margin: const EdgeInsets.only(bottom: 10),
                  child: ListTile(
                    title: Text(
                      '${s['subject_code']} — ${s['subject_name']}',
                      style: const TextStyle(fontWeight: FontWeight.bold),
                    ),
                    subtitle: Text(
                      '${s['department_code']} Y${s['year']} Div ${s['division_name']}$batch\n'
                      '${s['session_date']} • Present ${s['present_count']} / Absent ${s['absent_count']}',
                    ),
                    isThreeLine: true,
                    trailing: const Icon(Icons.edit_outlined),
                    onTap: () async {
                      final updated = await Navigator.push<bool>(
                        context,
                        MaterialPageRoute(
                          builder: (_) => EditSessionScreen(
                            api: widget.api,
                            sessionId: s['id'] as String,
                          ),
                        ),
                      );
                      if (updated == true) _load();
                    },
                  ),
                );
              },
            ),
    );
  }
}
