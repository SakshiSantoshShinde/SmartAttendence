import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import 'excel_upload_card.dart';

class SuperAdminScreen extends StatefulWidget {
  final ApiClient api;

  const SuperAdminScreen({super.key, required this.api});

  @override
  State<SuperAdminScreen> createState() => _SuperAdminScreenState();
}

class _SuperAdminScreenState extends State<SuperAdminScreen> {
  List<Map<String, dynamic>> _programmes = [];
  List<Map<String, dynamic>> _departments = [];
  List<Map<String, dynamic>> _holidays = [];
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final pResp = await widget.api.dio.get('/academic/programmes');
      final dResp = await widget.api.dio.get('/academic/departments');
      final hResp = await widget.api.dio.get('/academic/holidays');
      setState(() {
        _programmes = (pResp.data['programmes'] as List).cast<Map<String, dynamic>>();
        _departments = (dResp.data['departments'] as List).cast<Map<String, dynamic>>();
        _holidays = (hResp.data['holidays'] as List).cast<Map<String, dynamic>>();
      });
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _addProgramme() async {
    final nameCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add Programme'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Name (e.g. B.Tech)')),
            TextField(controller: codeCtrl, decoration: const InputDecoration(labelText: 'Code (e.g. BTECH)')),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
        ],
      ),
    );
    if (ok == true) {
      await widget.api.dio.post('/academic/programmes', data: {
        'name': nameCtrl.text.trim(),
        'code': codeCtrl.text.trim(),
      });
      _load();
    }
  }

  Future<void> _addDepartment() async {
    if (_programmes.isEmpty) return;
    int selectedProgId = (_programmes.first['id'] as num).toInt();
    final nameCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDlgState) => AlertDialog(
          title: const Text('Add Department'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<int>(
                value: selectedProgId,
                items: _programmes
                    .map((p) => DropdownMenuItem(
                          value: (p['id'] as num).toInt(),
                          child: Text(p['name'] as String),
                        ))
                    .toList(),
                onChanged: (v) => setDlgState(() => selectedProgId = v!),
                decoration: const InputDecoration(labelText: 'Programme'),
              ),
              TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Department Name')),
              TextField(controller: codeCtrl, decoration: const InputDecoration(labelText: 'Department Code')),
            ],
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Create')),
          ],
        ),
      ),
    );
    if (ok == true) {
      await widget.api.dio.post('/academic/departments', data: {
        'programmeId': selectedProgId,
        'name': nameCtrl.text.trim(),
        'code': codeCtrl.text.trim(),
      });
      _load();
    }
  }

  Future<void> _addHoliday() async {
    final dateCtrl = TextEditingController();
    final nameCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Add College Holiday'),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(controller: dateCtrl, decoration: const InputDecoration(labelText: 'Date (YYYY-MM-DD)')),
            TextField(controller: nameCtrl, decoration: const InputDecoration(labelText: 'Holiday Name')),
          ],
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Save')),
        ],
      ),
    );
    if (ok == true) {
      await widget.api.dio.post('/academic/holidays', data: {
        'holidayDate': dateCtrl.text.trim(),
        'name': nameCtrl.text.trim(),
      });
      _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Super Admin Console')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : RefreshIndicator(
              onRefresh: _load,
              child: ListView(
                padding: const EdgeInsets.all(16),
                children: [
                  ExcelUploadCard(
                    api: widget.api,
                    title: 'Bulk Create HODs',
                    subtitle: 'Columns: name, employee_id, email (@ritindia.edu), programme, department',
                    templateType: 'hods',
                    uploadEndpoint: '/uploads/hods',
                  ),
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text('Programmes', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                              FilledButton.tonalIcon(
                                onPressed: _addProgramme,
                                icon: const Icon(Icons.add),
                                label: const Text('Add'),
                              ),
                            ],
                          ),
                          ..._programmes.map((p) => ListTile(
                                dense: true,
                                title: Text('${p['name']} (${p['code']})'),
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
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text('Departments', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                              FilledButton.tonalIcon(
                                onPressed: _addDepartment,
                                icon: const Icon(Icons.add),
                                label: const Text('Add'),
                              ),
                            ],
                          ),
                          ..._departments.map((d) => ListTile(
                                dense: true,
                                title: Text('${d['name']} (${d['code']})'),
                                subtitle: Text(d['programme_name'] as String),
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
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              const Text('College Holiday Calendar', style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                              FilledButton.tonalIcon(
                                onPressed: _addHoliday,
                                icon: const Icon(Icons.add),
                                label: const Text('Add'),
                              ),
                            ],
                          ),
                          ..._holidays.map((h) => ListTile(
                                dense: true,
                                title: Text(h['name'] as String),
                                subtitle: Text(h['holiday_date'].toString().substring(0, 10)),
                                trailing: IconButton(
                                  icon: const Icon(Icons.delete_outline),
                                  onPressed: () async {
                                    await widget.api.dio.delete('/academic/holidays/${h['id']}');
                                    _load();
                                  },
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
