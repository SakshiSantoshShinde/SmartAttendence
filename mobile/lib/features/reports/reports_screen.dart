import 'dart:io';
import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../core/network/api_client.dart';

class ReportsScreen extends StatefulWidget {
  final ApiClient api;

  const ReportsScreen({super.key, required this.api});

  @override
  State<ReportsScreen> createState() => _ReportsScreenState();
}

class _ReportsScreenState extends State<ReportsScreen> {
  String _period = 'daily'; // daily | monthly | semester
  String _groupBy = 'student'; // student | subject | division | department
  bool _onlyDefaulters = false;
  final _thresholdCtrl = TextEditingController(text: '75');
  late final TextEditingController _dateCtrl;
  late final TextEditingController _monthCtrl;

  List<Map<String, dynamic>> _rows = [];
  bool _loading = false;
  bool _exporting = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    final now = DateTime.now();
    _dateCtrl = TextEditingController(text: DateFormat('yyyy-MM-dd').format(now));
    _monthCtrl = TextEditingController(text: DateFormat('yyyy-MM').format(now));
    _loadReport();
  }

  @override
  void dispose() {
    _thresholdCtrl.dispose();
    _dateCtrl.dispose();
    _monthCtrl.dispose();
    super.dispose();
  }

  Map<String, dynamic> _buildQueryParams() {
    final threshold = double.tryParse(_thresholdCtrl.text.trim()) ?? 75;
    return {
      'period': _period,
      'by': _onlyDefaulters ? 'student' : _groupBy,
      'threshold': threshold,
      if (_period == 'daily') 'date': _dateCtrl.text.trim(),
      if (_period == 'monthly') 'month': _monthCtrl.text.trim(),
    };
  }

  Future<void> _loadReport() async {
    setState(() {
      _loading = true;
      _error = null;
    });

    try {
      final endpoint = _onlyDefaulters ? '/reports/defaulters' : '/reports/summary';
      final resp = await widget.api.dio.get(
        endpoint,
        queryParameters: _buildQueryParams(),
      );
      final data = resp.data as Map<String, dynamic>;
      final list = (_onlyDefaulters ? data['defaulters'] : data['rows']) as List<dynamic>? ?? [];
      if (mounted) {
        setState(() {
          _rows = list.cast<Map<String, dynamic>>();
        });
      }
    } catch (e) {
      if (mounted) setState(() => _error = widget.api.extractError(e));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _exportReport(String format) async {
    setState(() => _exporting = true);
    try {
      final ext = format == 'excel' ? 'xlsx' : 'pdf';
      final resp = await widget.api.dio.get<List<int>>(
        '/reports/export/$format',
        queryParameters: _buildQueryParams(),
        options: Options(responseType: ResponseType.bytes),
      );
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/attendance_report.$ext');
      await file.writeAsBytes(resp.data!);
      await Share.shareXFiles([XFile(file.path)], text: 'Smart Attendance Report');
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(widget.api.extractError(e))),
        );
      }
    } finally {
      if (mounted) setState(() => _exporting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        SegmentedButton<String>(
          segments: const [
            ButtonSegment(value: 'daily', label: Text('Daily')),
            ButtonSegment(value: 'monthly', label: Text('Monthly')),
            ButtonSegment(value: 'semester', label: Text('Semester')),
          ],
          selected: {_period},
          onSelectionChanged: (s) {
            setState(() => _period = s.first);
            _loadReport();
          },
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            if (_period == 'daily')
              Expanded(
                flex: 2,
                child: TextField(
                  controller: _dateCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Date (YYYY-MM-DD)',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
            if (_period == 'monthly')
              Expanded(
                flex: 2,
                child: TextField(
                  controller: _monthCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Month (YYYY-MM)',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
            if (_period != 'semester') const SizedBox(width: 10),
            Expanded(
              child: TextField(
                controller: _thresholdCtrl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Min %',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
              ),
            ),
            const SizedBox(width: 8),
            FilledButton(
              onPressed: _loading ? null : _loadReport,
              child: const Text('Apply'),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: DropdownButtonFormField<String>(
                value: _groupBy,
                decoration: const InputDecoration(
                  labelText: 'View By',
                  border: OutlineInputBorder(),
                  isDense: true,
                ),
                items: const [
                  DropdownMenuItem(value: 'student', child: Text('Student')),
                  DropdownMenuItem(value: 'subject', child: Text('Subject')),
                  DropdownMenuItem(value: 'division', child: Text('Division')),
                  DropdownMenuItem(value: 'department', child: Text('Department')),
                ],
                onChanged: _onlyDefaulters
                    ? null
                    : (v) {
                        setState(() => _groupBy = v!);
                        _loadReport();
                      },
              ),
            ),
            const SizedBox(width: 10),
            FilterChip(
              label: const Text('Defaulters Only'),
              selected: _onlyDefaulters,
              onSelected: (val) {
                setState(() => _onlyDefaulters = val);
                _loadReport();
              },
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          children: [
            Expanded(
              child: SizedBox(
                height: 48,
                child: OutlinedButton.icon(
                  onPressed: _exporting ? null : () => _exportReport('excel'),
                  icon: const Icon(Icons.table_view_rounded),
                  label: const Text('Export Excel'),
                ),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: SizedBox(
                height: 48,
                child: FilledButton.tonalIcon(
                  onPressed: _exporting ? null : () => _exportReport('pdf'),
                  icon: const Icon(Icons.picture_as_pdf_rounded),
                  label: const Text('Export PDF'),
                ),
              ),
            ),
          ],
        ),
        const SizedBox(height: 16),
        if (_loading)
          const Center(child: CircularProgressIndicator())
        else if (_error != null)
          Text(_error!, style: const TextStyle(color: Colors.red))
        else if (_rows.isEmpty)
          const Card(
            child: Padding(
              padding: EdgeInsets.all(20),
              child: Text('No matching attendance records found.'),
            ),
          )
        else
          ..._rows.map((r) => _ReportRowCard(
                row: r,
                groupBy: _onlyDefaulters ? 'student' : _groupBy,
              )),
      ],
    );
  }
}

class _ReportRowCard extends StatelessWidget {
  final Map<String, dynamic> row;
  final String groupBy;

  const _ReportRowCard({required this.row, required this.groupBy});

  @override
  Widget build(BuildContext context) {
    final pct = (row['percentage'] as num?)?.toDouble() ?? 0;
    final below = row['belowThreshold'] == true;

    String title;
    String subtitle;
    if (groupBy == 'student') {
      title = '${row['roll_number']} — ${row['student_name']}';
      subtitle =
          '${row['department_code']} Y${row['year']} Div ${row['division_name']} • ${row['attended_lectures']}/${row['total_lectures']} lectures';
    } else if (groupBy == 'subject') {
      title = '${row['subject_code']} — ${row['subject_name']}';
      subtitle = '${row['department_code']} • Sessions held: ${row['sessions_held']}';
    } else if (groupBy == 'division') {
      title =
          '${row['department_code']} Y${row['year']} Sem${row['semester']} Div ${row['division_name']}';
      subtitle = 'Sessions held: ${row['sessions_held']}';
    } else {
      title = '${row['department_code']} — ${row['department_name']}';
      subtitle = 'Sessions held: ${row['sessions_held']}';
    }

    return Card(
      margin: const EdgeInsets.only(bottom: 8),
      child: ListTile(
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.w600)),
        subtitle: Text(subtitle),
        trailing: Container(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
          decoration: BoxDecoration(
            color: below ? Colors.red.shade50 : Colors.green.shade50,
            borderRadius: BorderRadius.circular(10),
          ),
          child: Text(
            '${pct.toStringAsFixed(1)}%',
            style: TextStyle(
              fontWeight: FontWeight.bold,
              color: below ? Colors.red.shade800 : Colors.green.shade800,
            ),
          ),
        ),
      ),
    );
  }
}
