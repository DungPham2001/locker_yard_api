import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'core/theme.dart';
import 'data/state.dart';
import 'features/auth.dart';
import 'features/shell.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setPreferredOrientations([DeviceOrientation.portraitUp]);
  runApp(const LockerYardApp());
}

class LockerYardApp extends StatefulWidget {
  const LockerYardApp({super.key});
  @override
  State<LockerYardApp> createState() => _LockerYardAppState();
}

class _LockerYardAppState extends State<LockerYardApp> {
  final state = AppState();
  bool splash = true;

  @override
  Widget build(BuildContext context) {
    return AppScope(
      state: state,
      child: ListenableBuilder(
        listenable: state,
        builder: (context, _) {
          return MaterialApp(
            title: 'LockerYard',
            debugShowCheckedModeBanner: false,
            themeMode: state.themeMode,
            theme: buildTheme(Pal.light),
            darkTheme: buildTheme(Pal.night),
            home: AnimatedSwitcher(
              duration: const Duration(milliseconds: 450),
              child: splash
                  ? SplashPage(key: const ValueKey('s'), onDone: () => setState(() => splash = false))
                  : !state.onboarded
                      ? OnboardingPage(key: const ValueKey('o'), onDone: () {
                          state.onboarded = true;
                          state.touch();
                        })
                      : !state.signedIn
                          ? const AuthFlow(key: ValueKey('a'))
                          : const Shell(key: ValueKey('h')),
            ),
          );
        },
      ),
    );
  }
}
