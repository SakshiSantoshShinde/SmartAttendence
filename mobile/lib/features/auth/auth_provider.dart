import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:google_sign_in/google_sign_in.dart';
import '../../core/config/app_config.dart';
import '../../core/network/api_client.dart';
import '../../core/storage/secure_storage_service.dart';
import '../../shared/models/user_model.dart';

class AuthProvider extends ChangeNotifier {
  final ApiClient _api;
  final SecureStorageService _storage;

  UserModel? _user;
  bool _initialized = false;
  bool _loading = false;
  String? _error;

  AuthProvider(this._api, this._storage);

  UserModel? get user => _user;
  bool get initialized => _initialized;
  bool get loading => _loading;
  String? get error => _error;
  bool get isAuthenticated => _user != null;

  Future<void> bootstrap() async {
    try {
      final token = await _storage.getAccessToken();
      final userJson = await _storage.getUserJson();
      if (token != null && userJson != null) {
        _user = UserModel.fromJson(jsonDecode(userJson) as Map<String, dynamic>);
        notifyListeners();
        try {
          final resp = await _api.dio.get('/auth/me');
          _user = UserModel.fromJson(resp.data['user'] as Map<String, dynamic>);
          await _storage.saveUserJson(jsonEncode(_user!.toJson()));
        } catch (_) {
          // Keep cached user if offline
        }
      }
    } finally {
      _initialized = true;
      notifyListeners();
    }
  }

  Future<bool> login(String email, String password) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final resp = await _api.dio.post(
        '/auth/login',
        data: {'email': email.trim(), 'password': password},
      );
      await _persistSession(resp.data as Map<String, dynamic>);
      return true;
    } catch (e) {
      _error = _api.extractError(e);
      return false;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<bool> signInWithGoogle() async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final googleSignIn = GoogleSignIn(
        scopes: ['email', 'profile'],
        serverClientId: AppConfig.googleServerClientId.isEmpty
            ? null
            : AppConfig.googleServerClientId,
      );
      await googleSignIn.signOut();
      final account = await googleSignIn.signIn();
      if (account == null) {
        _error = 'Google sign-in cancelled';
        return false;
      }

      if (!account.email.toLowerCase().endsWith('@${AppConfig.allowedEmailDomain}')) {
        await googleSignIn.signOut();
        _error = 'Please select your @${AppConfig.allowedEmailDomain} college email.';
        return false;
      }

      final auth = await account.authentication;
      final idToken = auth.idToken;
      if (idToken == null || idToken.isEmpty) {
        _error = 'Failed to retrieve Google ID token.';
        return false;
      }

      final resp = await _api.dio.post('/auth/google', data: {'idToken': idToken});
      await _persistSession(resp.data as Map<String, dynamic>);
      return true;
    } catch (e) {
      _error = _api.extractError(e);
      return false;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<bool> activateAccount(String token, String password) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final resp = await _api.dio.post(
        '/auth/activate',
        data: {'token': token.trim(), 'password': password},
      );
      await _persistSession(resp.data as Map<String, dynamic>);
      return true;
    } catch (e) {
      _error = _api.extractError(e);
      return false;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<String?> forgotPassword(String email) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      final resp = await _api.dio.post('/auth/forgot-password', data: {'email': email.trim()});
      return resp.data['message'] as String? ?? 'Reset instructions sent.';
    } catch (e) {
      _error = _api.extractError(e);
      return null;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<bool> resetPassword(String token, String newPassword) async {
    _loading = true;
    _error = null;
    notifyListeners();
    try {
      await _api.dio.post(
        '/auth/reset-password',
        data: {'token': token.trim(), 'newPassword': newPassword},
      );
      return true;
    } catch (e) {
      _error = _api.extractError(e);
      return false;
    } finally {
      _loading = false;
      notifyListeners();
    }
  }

  Future<void> logout() async {
    try {
      await _api.dio.post('/auth/logout');
    } catch (_) {
      // Clear local session even if offline
    }
    await _storage.clearAll();
    _user = null;
    notifyListeners();
  }

  Future<void> _persistSession(Map<String, dynamic> data) async {
    await _storage.saveTokens(
      accessToken: data['accessToken'] as String,
      refreshToken: data['refreshToken'] as String,
    );
    _user = UserModel.fromJson(data['user'] as Map<String, dynamic>);
    await _storage.saveUserJson(jsonEncode(_user!.toJson()));
  }
}
