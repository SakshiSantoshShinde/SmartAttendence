import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'core/network/api_client.dart';
import 'core/storage/local_db_service.dart';
import 'core/storage/secure_storage_service.dart';
import 'core/sync/sync_service.dart';
import 'features/auth/auth_provider.dart';
import 'features/auth/login_screen.dart';
import 'features/home/home_shell.dart';
import 'features/lectures/timetable_provider.dart';

class SmartAttendanceApp extends StatelessWidget {
  final ApiClient api;
  final SecureStorageService storage;
  final LocalDbService localDb;

  const SmartAttendanceApp({
    super.key,
    required this.api,
    required this.storage,
    required this.localDb,
  });

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        Provider<LocalDbService>.value(value: localDb),
        ChangeNotifierProvider(
          create: (_) => AuthProvider(api, storage)..bootstrap(),
        ),
        ChangeNotifierProvider(
          create: (_) => SyncService(api, localDb)..init(),
        ),
        ChangeNotifierProxyProvider<SyncService, TimetableProvider>(
          create: (ctx) => TimetableProvider(
            api,
            localDb,
            ctx.read<SyncService>(),
          ),
          update: (ctx, sync, prev) =>
              prev ?? TimetableProvider(api, localDb, sync),
        ),
      ],
      child: MaterialApp(
        title: 'RIT Smart Attendance',
        debugShowCheckedModeBanner: false,
        theme: ThemeData(
          useMaterial3: true,
          colorSchemeSeed: const Color(0xFF1565C0),
        ),
        home: Consumer<AuthProvider>(
          builder: (context, auth, _) {
            if (!auth.initialized) {
              return const Scaffold(
                body: Center(child: CircularProgressIndicator()),
              );
            }
            if (!auth.isAuthenticated) {
              return const LoginScreen();
            }
            return HomeShell(api: api);
          },
        ),
      ),
    );
  }
}
