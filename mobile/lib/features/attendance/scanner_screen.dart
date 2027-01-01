import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:mobile_scanner/mobile_scanner.dart';
import 'package:provider/provider.dart';
import '../../core/network/api_client.dart';
import '../../core/storage/local_db_service.dart';
import '../../shared/widgets/big_action_button.dart';
import '../lectures/lecture_models.dart';
import 'attendance_models.dart';
import 'review_attendance_screen.dart';

class ScannerScreen extends StatefulWidget {
  final ApiClient api;
  final TodayLecture lecture;
  final String sessionDate;

  const ScannerScreen({
    super.key,
    required this.api,
    required this.lecture,
    required this.sessionDate,
  });

  @override
  State<ScannerScreen> createState() => _ScannerScreenState();
}

class _ScannerScreenState extends State<ScannerScreen> {
  static const List<BarcodeFormat> _barcodeOnlyFormats = [
    BarcodeFormat.code128,
    BarcodeFormat.code39,
    BarcodeFormat.code93,
    BarcodeFormat.codabar,
    BarcodeFormat.ean13,
    BarcodeFormat.ean8,
    BarcodeFormat.itf,
    BarcodeFormat.upcA,
    BarcodeFormat.upcE,
  ];

  late final MobileScannerController _scannerController;
  AttendanceScanSessionState? _scanState;
  bool _loading = true;
  String? _loadError;
  ScanFeedback? _lastFeedback;
  String? _lastCode;
  DateTime? _lastCodeTime;
  bool _torchOn = false;
  bool _usingOfflineRoster = false;

  @override
  void initState() {
    super.initState();
    _scannerController = MobileScannerController(
      formats: _barcodeOnlyFormats,
      detectionSpeed: DetectionSpeed.normal,
    );
    _loadRoster();
  }

  @override
  void dispose() {
    _scannerController.dispose();
    super.dispose();
  }

  Future<void> _loadRoster() async {
    setState(() {
      _loading = true;
      _loadError = null;
    });
    try {
      final resp = await widget.api.dio.get(
        '/attendance/roster',
        queryParameters: {
          'divisionId': widget.lecture.divisionId,
          if (widget.lecture.batchId != null) 'batchId': widget.lecture.batchId,
        },
      );
      final students = (resp.data['students'] as List<dynamic>? ?? [])
          .map((e) => RosterStudent.fromJson(e as Map<String, dynamic>))
          .toList();
      if (mounted) {
        setState(() {
          _usingOfflineRoster = false;
          _scanState = AttendanceScanSessionState(
            targetDivisionId: widget.lecture.divisionId,
            targetBatchId: widget.lecture.batchId,
            classRoster: students,
          );
        });
      }
    } catch (e) {
      final cached = await context.read<LocalDbService>().getCachedRoster(
            widget.lecture.divisionId,
            widget.lecture.batchId,
          );
      if (!mounted) return;
      if (cached.isNotEmpty) {
        setState(() {
          _usingOfflineRoster = true;
          _scanState = AttendanceScanSessionState(
            targetDivisionId: widget.lecture.divisionId,
            targetBatchId: widget.lecture.batchId,
            classRoster: cached,
          );
        });
      } else {
        setState(() => _loadError = widget.api.extractError(e));
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _onBarcodeDetected(BarcodeCapture capture) {
    final state = _scanState;
    if (state == null || capture.barcodes.isEmpty) return;
    final rawValue = capture.barcodes.first.rawValue;
    if (rawValue == null || rawValue.trim().isEmpty) return;

    final now = DateTime.now();
    if (_lastCode == rawValue &&
        _lastCodeTime != null &&
        now.difference(_lastCodeTime!).inMilliseconds < 1400) {
      return;
    }
    _lastCode = rawValue;
    _lastCodeTime = now;

    final feedback = state.handleBarcode(rawValue);
    if (feedback.type == ScanOutcomeType.marked) {
      HapticFeedback.mediumImpact();
      SystemSound.play(SystemSoundType.click);
    } else if (feedback.type == ScanOutcomeType.unknown ||
        feedback.type == ScanOutcomeType.wrongClass) {
      HapticFeedback.heavyImpact();
    }

    setState(() => _lastFeedback = feedback);
  }

  Future<void> _openManualMarkSheet() async {
    final state = _scanState;
    if (state == null) return;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) {
        String query = '';
        return StatefulBuilder(
          builder: (ctx, setSheetState) {
            final filtered = state.classRoster.where((s) {
              if (query.isEmpty) return true;
              final q = query.toLowerCase();
              return s.name.toLowerCase().contains(q) ||
                  s.rollNumber.toLowerCase().contains(q);
            }).toList();

            return DraggableScrollableSheet(
              expand: false,
              initialChildSize: 0.75,
              maxChildSize: 0.92,
              builder: (_, scrollCtrl) => Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Manual Mark (No ID Card)',
                      style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      decoration: const InputDecoration(
                        prefixIcon: Icon(Icons.search),
                        hintText: 'Search by roll number or name',
                        border: OutlineInputBorder(),
                      ),
                      onChanged: (v) => setSheetState(() => query = v.trim()),
                    ),
                    const SizedBox(height: 10),
                    Expanded(
                      child: ListView.builder(
                        controller: scrollCtrl,
                        itemCount: filtered.length,
                        itemBuilder: (_, i) {
                          final student = filtered[i];
                          final method = state.presentMethods[student.studentId];
                          final isPresent = method != null;
                          return SwitchListTile(
                            value: isPresent,
                            title: Text('${student.rollNumber} — ${student.name}'),
                            subtitle: method != null
                                ? Text('Marked (${method.toUpperCase()})')
                                : const Text('Not marked'),
                            onChanged: (val) {
                              setSheetState(() {
                                state.setManualStatus(student.studentId, val);
                              });
                              setState(() {});
                            },
                          );
                        },
                      ),
                    ),
                  ],
                ),
              ),
            );
          },
        );
      },
    );
  }

  Future<void> _goToReview() async {
    final state = _scanState;
    if (state == null) return;
    final submitted = await Navigator.push<bool>(
      context,
      MaterialPageRoute(
        builder: (_) => ReviewAttendanceScreen(
          api: widget.api,
          lecture: widget.lecture,
          sessionDate: widget.sessionDate,
          scanState: state,
        ),
      ),
    );
    if (submitted == true && mounted) {
      Navigator.pop(context, true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Text('${widget.lecture.subjectCode} • ${widget.lecture.divisionBatchLabel}'),
        actions: [
          if (_usingOfflineRoster)
            const Padding(
              padding: EdgeInsets.only(right: 8),
              child: Chip(label: Text('OFFLINE', style: TextStyle(fontSize: 11))),
            ),
          IconButton(
            tooltip: 'Toggle Flash',
            icon: Icon(_torchOn ? Icons.flash_on : Icons.flash_off),
            onPressed: () {
              _scannerController.toggleTorch();
              setState(() => _torchOn = !_torchOn);
            },
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _loadError != null
              ? Center(child: Text(_loadError!))
              : Column(
                  children: [
                    Expanded(
                      child: Stack(
                        children: [
                          MobileScanner(
                            controller: _scannerController,
                            onDetect: _onBarcodeDetected,
                          ),
                          Positioned(
                            top: 16,
                            right: 16,
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 16,
                                vertical: 10,
                              ),
                              decoration: BoxDecoration(
                                color: Colors.black.withValues(alpha: 0.72),
                                borderRadius: BorderRadius.circular(24),
                              ),
                              child: Text(
                                'Present: ${_scanState!.presentCount} / ${_scanState!.classRoster.length}',
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 16,
                                  fontWeight: FontWeight.bold,
                                ),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.all(16),
                      color: Theme.of(context).colorScheme.surface,
                      child: SafeArea(
                        top: false,
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            if (_lastFeedback != null)
                              _FeedbackBanner(feedback: _lastFeedback!)
                            else
                              const Text(
                                'Point camera at student ID barcode to scan continuously.',
                                textAlign: TextAlign.center,
                              ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: SizedBox(
                                    height: 54,
                                    child: OutlinedButton.icon(
                                      onPressed: _openManualMarkSheet,
                                      icon: const Icon(Icons.person_add_alt_1),
                                      label: const Text('Manual'),
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 12),
                                Expanded(
                                  flex: 2,
                                  child: BigActionButton(
                                    label: 'Review (${_scanState!.presentCount})',
                                    icon: Icons.fact_check_outlined,
                                    onPressed: _goToReview,
                                  ),
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
    );
  }
}

class _FeedbackBanner extends StatelessWidget {
  final ScanFeedback feedback;

  const _FeedbackBanner({required this.feedback});

  @override
  Widget build(BuildContext context) {
    Color bg;
    Color fg;
    IconData icon;

    switch (feedback.type) {
      case ScanOutcomeType.marked:
        bg = Colors.green.shade50;
        fg = Colors.green.shade900;
        icon = Icons.check_circle;
      case ScanOutcomeType.duplicate:
        bg = Colors.blue.shade50;
        fg = Colors.blue.shade900;
        icon = Icons.info;
      case ScanOutcomeType.wrongClass:
      case ScanOutcomeType.unknown:
        bg = Colors.red.shade50;
        fg = Colors.red.shade900;
        icon = Icons.warning_amber_rounded;
    }

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(12),
      ),
      child: Row(
        children: [
          Icon(icon, color: fg),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              feedback.message,
              style: TextStyle(color: fg, fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    );
  }
}
