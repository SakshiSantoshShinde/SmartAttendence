import 'dart:io';
import 'package:dio/dio.dart';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import '../../core/network/api_client.dart';

class ExcelUploadCard extends StatefulWidget {
  final ApiClient api;
  final String title;
  final String subtitle;
  final String templateType;
  final String uploadEndpoint;
  final Map<String, String> Function()? extraFieldsBuilder;
  final VoidCallback? onSuccess;

  const ExcelUploadCard({
    super.key,
    required this.api,
    required this.title,
    required this.subtitle,
    required this.templateType,
    required this.uploadEndpoint,
    this.extraFieldsBuilder,
    this.onSuccess,
  });

  @override
  State<ExcelUploadCard> createState() => _ExcelUploadCardState();
}

class _ExcelUploadCardState extends State<ExcelUploadCard> {
  bool _busy = false;
  String? _summary;
  List<Map<String, dynamic>> _errors = [];

  Future<void> _downloadTemplate() async {
    setState(() {
      _busy = true;
      _summary = null;
    });
    try {
      final resp = await widget.api.dio.get<List<int>>(
        '/uploads/templates/${widget.templateType}',
        options: Options(responseType: ResponseType.bytes),
      );
      final dir = await getTemporaryDirectory();
      final file = File('${dir.path}/${widget.templateType}_template.xlsx');
      await file.writeAsBytes(resp.data!);
      await Share.shareXFiles([XFile(file.path)],
          text: '${widget.title} Template');
    } catch (e) {
      setState(() => _summary = widget.api.extractError(e));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _pickAndUpload() async {
    final picked = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: ['xlsx'],
    );
    if (picked == null || picked.files.single.path == null) return;

    setState(() {
      _busy = true;
      _summary = null;
      _errors = [];
    });

    try {
      final path = picked.files.single.path!;
      final formMap = <String, dynamic>{
        'file': await MultipartFile.fromFile(path,
            filename: picked.files.single.name),
      };
      if (widget.extraFieldsBuilder != null) {
        formMap.addAll(widget.extraFieldsBuilder!());
      }

      final resp = await widget.api.dio.post(
        widget.uploadEndpoint,
        data: FormData.fromMap(formMap),
      );

      final data = resp.data as Map<String, dynamic>;
      final errList = (data['errors'] as List<dynamic>? ?? [])
          .cast<Map<String, dynamic>>();

      setState(() {
        _errors = errList;
        _summary =
            'Upload complete. Created/Updated: ${data['createdCount'] ?? data['upsertedCount'] ?? data['slotsCreated'] ?? 0}, Errors: ${data['errorCount'] ?? errList.length}';
      });
      widget.onSuccess?.call();
    } on DioException catch (e) {
      final data = e.response?.data;
      if (data is Map &&
          data['details'] is Map &&
          data['details']['errors'] is List) {
        setState(() {
          _errors = (data['details']['errors'] as List<dynamic>)
              .cast<Map<String, dynamic>>();
          _summary = data['error']?.toString() ?? 'Validation errors found';
        });
      } else {
        setState(() => _summary = widget.api.extractError(e));
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 16),
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.title,
                style:
                    const TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 4),
            Text(widget.subtitle,
                style: TextStyle(color: Colors.grey.shade700)),
            const SizedBox(height: 14),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 48,
                    child: OutlinedButton.icon(
                      onPressed: _busy ? null : _downloadTemplate,
                      icon: const Icon(Icons.download_rounded),
                      label: const Text('Template'),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: SizedBox(
                    height: 48,
                    child: FilledButton.icon(
                      onPressed: _busy ? null : _pickAndUpload,
                      icon: const Icon(Icons.upload_file_rounded),
                      label: const Text('Upload .xlsx'),
                    ),
                  ),
                ),
              ],
            ),
            if (_busy) ...[
              const SizedBox(height: 12),
              const LinearProgressIndicator(),
            ],
            if (_summary != null) ...[
              const SizedBox(height: 12),
              Text(_summary!,
                  style: const TextStyle(fontWeight: FontWeight.w600)),
            ],
            if (_errors.isNotEmpty) ...[
              const SizedBox(height: 8),
              ..._errors.take(20).map(
                    (err) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Text(
                        'Row ${err['row']} (${err['field']}): ${err['message']}',
                        style: TextStyle(
                            color: Colors.red.shade800, fontSize: 13),
                      ),
                    ),
                  ),
            ],
          ],
        ),
      ),
    );
  }
}
