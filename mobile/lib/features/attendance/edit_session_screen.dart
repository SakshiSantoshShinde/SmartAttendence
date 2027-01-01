import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import '../../shared/widgets/big_action_button.dart';

class EditSessionScreen extends StatefulWidget {
  final ApiClient api;
  final String sessionId;

  const EditSessionScreen({
    super.key,
    required this.api,
    required this.sessionId,
  });

  @override
  State<EditSessionScreen> createState() => _EditSessionScreenState();
}

class _EditSessionScreenState extends State<EditSessionScreen> {
  Map<String, dynamic>? _session;
  List<Map<String, dynamic>> _records = [];
  final Map<int, String> _pendingChanges = {};
  bool _loading = true;
  bool _saving = false;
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
      final resp = await widget.api.dio.get('/attendance/sessions/${widget.sessionId}');
      setState(() {
        _session = resp.data['session'] as Map<String, dynamic>;
        _records = (resp.data['records'] as List<dynamic>)
            .cast<Map<String, dynamic>>();
      });
    } catch (e) {
      setState(() => _error = widget.api.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _saveChanges() async {
    if (_pendingChanges.isEmpty) {
      Navigator.pop(context, false);
      return;
    }

    setState(() {
      _saving = true;
      _error = null;
    });

    try {
      final updates = _pendingChanges.entries
          .map((e) => {'studentId': e.key, 'status': e.value})
          .toList();

      await widget.api.dio.put(
        '/attendance/sessions/${widget.sessionId}',
        data: {'updates': updates},
      );

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Attendance updated.')),
        );
        Navigator.pop(context, true);
      }
    } catch (e) {
      setState(() => _error = widget.api.extractError(e));
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Edit Submitted Attendance')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null && _session == null
              ? Center(child: Text(_error!))
              : Column(
                  children: [
                    if (_session != null)
                      ListTile(
                        title: Text(
                          '${_session!['subject_code']} — ${_session!['subject_name']}',
                          style: const TextStyle(fontWeight: FontWeight.bold),
                        ),
                        subtitle: Text(
                          '${_session!['department_code']} Y${_session!['year']} Sem${_session!['semester']} Div ${_session!['division_name']} • ${_session!['session_date']}',
                        ),
                      ),
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.all(8),
                        child: Text(_error!, style: const TextStyle(color: Colors.red)),
                      ),
                    const Divider(height: 1),
                    Expanded(
                      child: ListView.builder(
                        itemCount: _records.length,
                        itemBuilder: (_, i) {
                          final rec = _records[i];
                          final sid = (rec['studentId'] as num).toInt();
                          final currentStatus = _pendingChanges[sid] ?? rec['status'] as String;
                          final isPresent = currentStatus == 'present';
                          return SwitchListTile(
                            value: isPresent,
                            title: Text('${rec['rollNumber']} — ${rec['name']}'),
                            subtitle: Text(
                              isPresent
                                  ? 'Present (${(rec['method'] as String).toUpperCase()})'
                                  : 'Absent',
                            ),
                            onChanged: (val) {
                              setState(() {
                                _pendingChanges[sid] = val ? 'present' : 'absent';
                              });
                            },
                          );
                        },
                      ),
                    ),
                    Padding(
                      padding: const EdgeInsets.all(16),
                      child: SafeArea(
                        top: false,
                        child: BigActionButton(
                          label: 'Save Changes',
                          icon: Icons.save_rounded,
                          loading: _saving,
                          onPressed: _saveChanges,
                        ),
                      ),
                    ),
                  ],
                ),
    );
  }
}
