import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import '../../shared/models/user_model.dart';
import 'excel_upload_card.dart';

class CoordinatorScreen extends StatefulWidget {
  final ApiClient api;
  final UserModel user;

  const CoordinatorScreen({super.key, required this.api, required this.user});

  @override
  State<CoordinatorScreen> createState() => _CoordinatorScreenState();
}

class _CoordinatorScreenState extends State<CoordinatorScreen> {
  int? _selectedDivisionId;
  List<Map<String, dynamic>> _students = [];
  final Set<int> _heldBackIds = {};

  @override
  void initState() {
    super.initState();
    if (widget.user.coordinatedDivisions.isNotEmpty) {
      _selectedDivisionId = widget.user.coordinatedDivisions.first.id;
      _loadStudents();
    }
  }

  Future<void> _loadStudents() async {
    if (_selectedDivisionId == null) return;
    final resp = await widget.api.dio.get('/students', queryParameters: {
      'divisionId': _selectedDivisionId,
    });
    if (mounted) {
      setState(() {
        _students = (resp.data['students'] as List).cast<Map<String, dynamic>>();
      });
    }
  }

  Future<void> _promoteStudents() async {
    if (_selectedDivisionId == null) return;
    final targetIdCtrl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Promote to Next Semester'),
        content: TextField(
          controller: targetIdCtrl,
          keyboardType: TextInputType.number,
          decoration: const InputDecoration(
            labelText: 'Target Next-Semester Division ID',
            hintText: 'e.g. 2',
          ),
        ),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(ctx, true), child: const Text('Promote')),
        ],
      ),
    );
    if (ok == true) {
      final toDivId = int.tryParse(targetIdCtrl.text.trim());
      if (toDivId == null) return;
      final resp = await widget.api.dio.post('/students/promote', data: {
        'fromDivisionId': _selectedDivisionId,
        'toDivisionId': toDivId,
        'heldBackStudentIds': _heldBackIds.toList(),
      });
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(
              'Promoted: ${resp.data['promotedCount']}, Held Back: ${resp.data['heldBackCount']}',
            ),
          ),
        );
        _loadStudents();
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final divs = widget.user.coordinatedDivisions;

    return Scaffold(
      appBar: AppBar(title: const Text('Class Coordinator Console')),
      body: divs.isEmpty
          ? const Center(child: Text('No division assigned to you yet.'))
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                DropdownButtonFormField<int>(
                  value: _selectedDivisionId,
                  decoration: const InputDecoration(
                    labelText: 'Coordinated Division',
                    border: OutlineInputBorder(),
                  ),
                  items: divs
                      .map((d) => DropdownMenuItem(
                            value: d.id,
                            child: Text('Year ${d.year} Sem ${d.semester} - Div ${d.name}'),
                          ))
                      .toList(),
                  onChanged: (v) {
                    setState(() => _selectedDivisionId = v);
                    _loadStudents();
                  },
                ),
                const SizedBox(height: 16),
                ExcelUploadCard(
                  api: widget.api,
                  title: 'Upload Student List',
                  subtitle: 'Columns: roll_number, name, barcode_value, division, batch',
                  templateType: 'students',
                  uploadEndpoint: '/uploads/students',
                  extraFieldsBuilder: () => {
                    if (_selectedDivisionId != null)
                      'divisionId': _selectedDivisionId.toString(),
                  },
                  onSuccess: _loadStudents,
                ),
                ExcelUploadCard(
                  api: widget.api,
                  title: 'Upload Division Timetable',
                  subtitle: 'Auto-adds subjects; validates teacher IDs & slot clashes',
                  templateType: 'timetable',
                  uploadEndpoint: '/uploads/timetable',
                  extraFieldsBuilder: () => {
                    if (_selectedDivisionId != null)
                      'divisionId': _selectedDivisionId.toString(),
                  },
                ),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('Students in Division (${_students.length})',
                            style: const TextStyle(fontSize: 17, fontWeight: FontWeight.bold)),
                        const SizedBox(height: 4),
                        const Text('Check any student held back before promoting to next semester.'),
                        const SizedBox(height: 8),
                        SizedBox(
                          width: double.infinity,
                          height: 48,
                          child: FilledButton.icon(
                            onPressed: _students.isEmpty ? null : _promoteStudents,
                            icon: const Icon(Icons.upgrade_rounded),
                            label: const Text('Promote Non-Held-Back Students'),
                          ),
                        ),
                        const SizedBox(height: 8),
                        ..._students.map((s) {
                          final sid = (s['id'] as num).toInt();
                          return CheckboxListTile(
                            value: _heldBackIds.contains(sid),
                            onChanged: (checked) {
                              setState(() {
                                if (checked == true) {
                                  _heldBackIds.add(sid);
                                } else {
                                  _heldBackIds.remove(sid);
                                }
                              });
                            },
                            title: Text('${s['roll_number']} - ${s['name']}'),
                            subtitle: Text('Barcode: ${s['barcode_value']} • Batch: ${s['batch_name'] ?? 'All'}'),
                          );
                        }),
                      ],
                    ),
                  ),
                ),
              ],
            ),
    );
  }
}
