import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/sync/sync_service.dart';
import '../../shared/widgets/big_action_button.dart';

class PendingSyncScreen extends StatelessWidget {
  const PendingSyncScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final sync = context.watch<SyncService>();
    final pending = sync.pendingSessions;

    return Scaffold(
      appBar: AppBar(title: const Text('Offline Sync & Pending Uploads')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          if (pending.isNotEmpty)
            Card(
              color: Colors.amber.shade50,
              child: ListTile(
                leading: Icon(Icons.warning_amber_rounded, color: Colors.amber.shade900),
                title: Text(
                  '${pending.length} session(s) waiting to upload',
                  style: const TextStyle(fontWeight: FontWeight.bold),
                ),
                subtitle: const Text(
                  'Do not uninstall the app or clear app data until all pending records have synced.',
                ),
              ),
            ),
          const SizedBox(height: 12),
          BigActionButton(
            label: pending.isEmpty ? 'No Pending Sessions' : 'Sync Pending Now (${pending.length})',
            icon: Icons.cloud_sync_rounded,
            loading: sync.isSyncing,
            onPressed: pending.isEmpty
                ? null
                : () async {
                    final synced = await sync.syncNow();
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        SnackBar(content: Text('Synced $synced session(s).')),
                      );
                    }
                  },
          ),
          const SizedBox(height: 10),
          SizedBox(
            height: 50,
            child: OutlinedButton.icon(
              onPressed: sync.isRefreshingBundle
                  ? null
                  : () async {
                      final ok = await sync.refreshOfflineBundle();
                      if (context.mounted) {
                        ScaffoldMessenger.of(context).showSnackBar(
                          SnackBar(
                            content: Text(
                              ok
                                  ? 'Offline timetable & student lists updated.'
                                  : 'Failed to refresh offline cache.',
                            ),
                          ),
                        );
                      }
                    },
              icon: const Icon(Icons.download_for_offline_outlined),
              label: Text(
                sync.lastSyncedAt != null
                    ? 'Refresh Offline Cache (Last: ${sync.lastSyncedAt!.substring(0, 16)})'
                    : 'Download Offline Cache Now',
              ),
            ),
          ),
          if (sync.lastSyncError != null) ...[
            const SizedBox(height: 10),
            Text(sync.lastSyncError!, style: const TextStyle(color: Colors.red)),
          ],
          const SizedBox(height: 20),
          const Text(
            'Queued Sessions',
            style: TextStyle(fontSize: 17, fontWeight: FontWeight.bold),
          ),
          const SizedBox(height: 8),
          if (pending.isEmpty)
            const Card(
              child: Padding(
                padding: EdgeInsets.all(16),
                child: Text('All attendance records are synced with the server.'),
              ),
            )
          else
            ...pending.map(
              (item) => Card(
                margin: const EdgeInsets.only(bottom: 10),
                child: ListTile(
                  leading: Icon(
                    item.status == 'failed' ? Icons.error_outline : Icons.schedule_send_rounded,
                    color: item.status == 'failed' ? Colors.red : Colors.orange,
                  ),
                  title: Text(item.label, style: const TextStyle(fontWeight: FontWeight.bold)),
                  subtitle: Text(
                    '${item.sessionDate} • Present ${item.presentCount}/${item.totalCount}\n'
                    'ID: ${item.sessionId.substring(0, 8)}... • Retries: ${item.retryCount}'
                    '${item.errorMessage != null ? '\nError: ${item.errorMessage}' : ''}',
                  ),
                  isThreeLine: true,
                ),
              ),
            ),
        ],
      ),
    );
  }
}
