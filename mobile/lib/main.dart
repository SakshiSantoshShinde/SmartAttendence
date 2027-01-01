import 'package:flutter/material.dart';
import 'app.dart';
import 'core/network/api_client.dart';
import 'core/storage/local_db_service.dart';
import 'core/storage/secure_storage_service.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  final storage = SecureStorageService();
  final localDb = LocalDbService();
  final api = ApiClient(storage);
  runApp(
    SmartAttendanceApp(
      api: api,
      storage: storage,
      localDb: localDb,
    ),
  );
}
