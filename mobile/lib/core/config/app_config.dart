class AppConfig {
  /// Default uses 10.0.2.2 for Android Emulator pointing to host machine port 4000.
  /// Override at build time with:
  /// flutter run --dart-define=API_BASE_URL=https://your-server/api/v1
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'http://10.0.2.2:4000/api/v1',
  );

  static const String allowedEmailDomain = 'ritindia.edu';

  /// Optional Web Client ID for Google Sign-In server token verification
  static const String googleServerClientId = String.fromEnvironment(
    'GOOGLE_SERVER_CLIENT_ID',
    defaultValue: '',
  );
}
