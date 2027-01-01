import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import 'excel_upload_card.dart';

class HodScreen extends StatefulWidget {
  final ApiClient api;

  const HodScreen({super.key, required this.api});

  @override
  State<HodScreen> createState() => _HodScreenState();
}

class _HodScreenState extends State<HodScreen> {
  List<Map<String, dynamic>> _teachers = [];
  List<Map<String, dynamic>> _divisions = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final uResp = await widget.api.dio.get('/users', queryParameters: {'role': 'teacher'});
      final dResp = await widget.api.dio.get('/academic/divisions');
      setState(() {
        _teachers = (uResp.data['users'] as List).cast<Map<String, dynamic>>();
        _divisions = (dResp.data['divisions'] as List).cast<Map<String, dynamic>>();
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _toggleStatus(Map<String, dynamic> teacher) async {
    final nextStatus = teacher['status'] == 'disabled' ? 'active' : 'disabled';
    await widget.api.dio.patch('/users/${teacher['id']}/status', data: {'status': nextStatus});
    _load();
  }

  Future<void> _assignCoordinator(Map<String, dynamic> division) async {
    if (_teachers.isEmpty) return;
    int selectedTeacherId = (_teachers.first['id'] as num).toInt();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlg) => AlertDialog(
          title: Text('Assign Coordinator: Div ${division['name']}'),
          content: DropdownButtonFormField<int>(
            value: selectedTeacherId,
            items: _teachers
                .where((t) => t['status'] != 'disabled')
                .map((t) => DropdownMenuItem(
                      value: (t['id'] as num).toInt(),
                      child: Text('${t['name']} (${t['employee_id']})'),
                    ))
                .toList(),
            onChanged: (v) => setDlg(() => selectedTeacherId = v!),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Assign')),
          ],
        ),
      ),
    );
    if (ok == true) {
      await widget.api.dio.put('/academic/divisions/${division['id']}/coordinator', data: {
        'teacherId': selectedTeacherId,
      });
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('HOD Console')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  ExcelUploadCard(
                    api: widget.api,
                    title: 'Bulk Create Teachers',
                    subtitle: 'Columns: name, employee_id, email (@ritindia.edu), department',
                    templateType: 'teachers',
                    uploadEndpoint: '/uploads/teachers',
                    onSuccess: _load,
                  ),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Divisions & Class Coordinators',
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 8),
                          ..._divisions.map((d) => ListTile(
                                title: Text('Year ${d['year']} Sem ${d['semester']} - Div ${d['name']}'),
                                subtitle: Text(
                                    'Coordinator: ${d['coordinator_name'] ?? 'Unassigned'}'),
                                trailing: TextButton(
                                  onPressed: () => _assignCoordinator(d),
                                  child: const Text('Assign'),
                                ),
                              )),
                        ],
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text('Department Teachers',
                              style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                          const SizedBox(height: 8),
                          ..._teachers.map((t) => ListTile(
                                title: Text('${t['name']} (${t['employee_id']})'),
                                subtitle: Text('${t['email']} • ${t['status']}'),
                                trailing: TextButton(
                                  onPressed: () => _toggleStatus(t),
                                  child: Text(t['status'] == 'disabled' ? 'Enable' : 'Disable'),
                                ),
                              )),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
    );
  }
}
