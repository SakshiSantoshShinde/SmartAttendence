import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../shared/widgets/big_action_button.dart';
import 'auth_provider.dart';

class ActivateResetScreen extends StatefulWidget {
  final bool isActivation;

  const ActivateResetScreen({super.key, required this.isActivation});

  @override
  State<ActivateResetScreen> createState() => _ActivateResetScreenState();
}

class _ActivateResetScreenState extends State<ActivateResetScreen> {
  final _emailCtrl = TextEditingController();
  final _tokenCtrl = TextEditingController();
  final _passCtrl = TextEditingController();
  String? _statusMsg;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _tokenCtrl.dispose();
    _passCtrl.dispose();
    super.dispose();
  }

  Future<void> _requestReset() async {
    if (_emailCtrl.text.trim().isEmpty) return;
    final msg = await context.read<AuthProvider>().forgotPassword(_emailCtrl.text);
    if (msg != null && mounted) {
      setState(() => _statusMsg = msg);
    }
  }

  Future<void> _submitTokenAndPassword() async {
    final auth = context.read<AuthProvider>();
    if (_tokenCtrl.text.trim().isEmpty || _passCtrl.text.length < 8) {
      setState(() => _statusMsg = 'Enter a valid token and password (min 8 chars).');
      return;
    }

    final ok = widget.isActivation
        ? await auth.activateAccount(_tokenCtrl.text, _passCtrl.text)
        : await auth.resetPassword(_tokenCtrl.text, _passCtrl.text);

    if (ok && mounted) {
      Navigator.pop(context);
    }
  }

  @override
  Widget build(BuildContext context) {
    final auth = context.watch<AuthProvider>();
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.isActivation ? 'Activate Account' : 'Reset Password'),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!widget.isActivation) ...[
              TextField(
                controller: _emailCtrl,
                keyboardType: TextInputType.emailAddress,
                decoration: const InputDecoration(
                  labelText: 'College Email (@ritindia.edu)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 12),
              BigActionButton(
                label: 'Send Reset Link',
                icon: Icons.send_rounded,
                loading: auth.loading,
                onPressed: _requestReset,
              ),
              const Divider(height: 36),
            ],
            if (_statusMsg != null) ...[
              Card(
                color: Colors.green.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(_statusMsg!),
                ),
              ),
              const SizedBox(height: 12),
            ],
            if (auth.error != null) ...[
              Card(
                color: Colors.red.shade50,
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Text(auth.error!, style: TextStyle(color: Colors.red.shade900)),
                ),
              ),
              const SizedBox(height: 12),
            ],
            TextField(
              controller: _tokenCtrl,
              decoration: const InputDecoration(
                labelText: 'Token from Email Link',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 14),
            TextField(
              controller: _passCtrl,
              obscureText: true,
              decoration: const InputDecoration(
                labelText: 'New Password (min 8 chars)',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 20),
            BigActionButton(
              label: widget.isActivation ? 'Activate & Sign In' : 'Update Password',
              icon: Icons.check_circle_outline,
              loading: auth.loading,
              onPressed: _submitTokenAndPassword,
            ),
          ],
        ),
      ),
    );
  }
}
