import 'package:dio/dio.dart';
import '../config/app_config.dart';
import '../storage/secure_storage_service.dart';

class ApiClient {
  final SecureStorageService _storage;
  late final Dio dio;

  ApiClient(this._storage) {
    dio = Dio(
      BaseOptions(
        baseUrl: AppConfig.apiBaseUrl,
        connectTimeout: const Duration(seconds: 15),
        receiveTimeout: const Duration(seconds: 30),
        headers: {'Content-Type': 'application/json'},
      ),
    );

    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) async {
          final token = await _storage.getAccessToken();
          if (token != null && token.isNotEmpty) {
            options.headers['Authorization'] = 'Bearer $token';
          }
          handler.next(options);
        },
        onError: (err, handler) async {
          if (err.response?.statusCode == 401 &&
              err.requestOptions.extra['retried'] != true &&
              !err.requestOptions.path.contains('/auth/login') &&
              !err.requestOptions.path.contains('/auth/refresh')) {
            final refresh = await _storage.getRefreshToken();
            if (refresh != null && refresh.isNotEmpty) {
              try {
                final refreshDio = Dio(BaseOptions(baseUrl: AppConfig.apiBaseUrl));
                final resp = await refreshDio.post(
                  '/auth/refresh',
                  data: {'refreshToken': refresh},
                );
                final newAccess = resp.data['accessToken'] as String;
                final newRefresh = resp.data['refreshToken'] as String;
                await _storage.saveTokens(
                  accessToken: newAccess,
                  refreshToken: newRefresh,
                );
                final opts = err.requestOptions;
                opts.headers['Authorization'] = 'Bearer $newAccess';
                opts.extra['retried'] = true;
                final retryResp = await dio.fetch(opts);
                return handler.resolve(retryResp);
              } catch (_) {
                await _storage.clearAll();
              }
            }
          }
          handler.next(err);
        },
      ),
    );
  }

  String extractError(Object err) {
    if (err is DioException) {
      final data = err.response?.data;
      if (data is Map && data['error'] != null) {
        return data['error'].toString();
      }
      return err.message ?? 'Network error';
    }
    return err.toString();
  }
}
