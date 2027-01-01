import 'package:flutter/material.dart';
import '../../core/network/api_client.dart';
import '../../shared/models/user_model.dart';
import 'coordinator_screen.dart';
import 'hod_screen.dart';
import 'super_admin_screen.dart';

class AdminHubScreen extends StatelessWidget {
  final ApiClient api;
  final UserModel user;

  const AdminHubScreen({super.key, required this.api, required this.user});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        if (user.isSuperAdmin)
          _RoleTile(
            icon: Icons.admin_panel_settings_rounded,
            title: 'Super Admin Console',
            subtitle: 'Programmes, Departments, HOD Uploads, Holidays',
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => SuperAdminScreen(api: api)),
            ),
          ),
        if (user.isHod)
          _RoleTile(
            icon: Icons.school_rounded,
            title: 'HOD Console',
            subtitle: 'Teachers Upload, Enable/Disable Staff, Assign Coordinators',
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(builder: (_) => HodScreen(api: api)),
            ),
          ),
        if (user.isCoordinator)
          _RoleTile(
            icon: Icons.manage_accounts_rounded,
            title: 'Class Coordinator Console',
            subtitle: 'Student List, Timetable Upload, Semester Promotion',
            onTap: () => Navigator.push(
              context,
              MaterialPageRoute(
                builder: (_) => CoordinatorScreen(api: api, user: user),
              ),
            ),
          ),
      ],
    );
  }
}

class _RoleTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  const _RoleTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      margin: const EdgeInsets.only(bottom: 12),
      child: ListTile(
        contentPadding: const EdgeInsets.all(16),
        leading: CircleAvatar(radius: 26, child: Icon(icon, size: 28)),
        title: Text(title, style: const TextStyle(fontWeight: FontWeight.bold)),
        subtitle: Text(subtitle),
        trailing: const Icon(Icons.chevron_right_rounded),
        onTap: onTap,
      ),
    );
  }
}
