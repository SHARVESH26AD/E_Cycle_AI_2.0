# E-Cycle AI Android app

This Android WebView app opens the hosted E-Cycle AI website at https://e-cycle-ai-2-0.onrender.com.

## Build APK
The GitHub Actions workflow builds a debug APK whenever files under android/ change, or when manually run from Actions. Download the artifact named E-Cycle-AI-Android-APK and extract app-debug.apk.

## Note
The APK requires internet access and the website to be deployed and available. It is a WebView wrapper, not an offline AI model. Camera/file upload support depends on the website and Android WebView permissions.