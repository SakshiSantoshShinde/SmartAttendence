# Smart Attendance Management System

Barcode-based college attendance management system built with **Node.js + Express + PostgreSQL** and **Flutter (Android Studio & iOS)**.

---

## Project Structure

- `backend/` — Node.js Express REST API, PostgreSQL migrations, seeders, ExcelJS templates & validators, Jest tests
- `mobile/` — Android Studio-ready Flutter app (Android & iOS)
- `samples/` — Sample `.xlsx` files (`hods_sample.xlsx`, `teachers_sample.xlsx`, `students_sample.xlsx`, `timetable_sample.xlsx`)
- `scripts/` — Daily automated PostgreSQL backup scripts (`backup_db.sh`, `backup_db.ps1`)

---

## Prerequisites

- **Node.js** 20+ (`node -v`)
- **PostgreSQL** 15+
- **Flutter SDK** 3.24+ & **Android Studio** (with Android SDK & Gradle)
- **Xcode** (macOS only, for iOS builds)

---

## 1. Backend Setup

1. Create PostgreSQL database:
   ```sql
   CREATE DATABASE smart_attendance;
   ```

2. Configure environment variables:
   ```bash
   cd backend
   copy .env.example .env
   ```
   Edit `.env` with your `DATABASE_URL`, JWT secrets, `GOOGLE_CLIENT_ID`, and `SUPER_ADMIN_*` credentials.

3. Install dependencies, run migrations, and seed Super Admin (plus optional demo structure):
   ```bash
   npm install
   npm run migrate
   npm run seed        # Seeds Super Admin from .env
   npm run seed:demo   # Optional: also seeds B.Tech/Diploma/BBA/MBA, departments, sample division & holiday
   ```

4. Start the backend server:
   ```bash
   npm run dev
   ```
   Health check: `GET http://localhost:4000/health`

5. Run backend tests:
   ```bash
   npm test
   ```

---

## 2. Mobile App Setup (Android Studio — Android & iOS)

1. Open **Android Studio** -> **Open** -> select the `mobile/` folder.
2. Ensure Flutter & Dart plugins are installed in Android Studio (`Settings -> Plugins`).
3. Fetch packages:
   ```bash
   cd mobile
   flutter pub get
   ```
4. **Android configuration**:
   - `mobile/android/local.properties` is auto-created by Android Studio/Flutter with `sdk.dir` and `flutter.sdk`.
   - For Google Sign-In on Android, register your debug/release SHA-1 fingerprint in Firebase/Google Cloud Console and set `GOOGLE_SERVER_CLIENT_ID` when running.
   - Run on Android Emulator (backend on host `localhost:4000` is mapped automatically to `http://10.0.2.2:4000/api/v1`):
     ```bash
     flutter run
     ```
   - Or pass a custom server URL (for a physical phone on LAN or HTTPS server):
     ```bash
     flutter run --dart-define=API_BASE_URL=https://attendance.ritindia.edu/api/v1 --dart-define=GOOGLE_SERVER_CLIENT_ID=your-web-client-id.apps.googleusercontent.com
     ```
5. **iOS configuration (macOS)**:
   ```bash
   cd mobile/ios
   pod install
   cd ..
   flutter run -d ios
   ```
   - `NSCameraUsageDescription` is pre-configured in `mobile/ios/Runner/Info.plist`.
   - For Google Sign-In on iOS, add your `CFBundleURLTypes` reversed client ID to `Info.plist`.

---

## 3. Daily Database Backups

- **Linux/macOS (`cron`)**: schedule `scripts/backup_db.sh` daily (e.g. `0 2 * * * /path/to/scripts/backup_db.sh`).
- **Windows Task Scheduler**: schedule `scripts/backup_db.ps1` daily at 02:00 AM.
