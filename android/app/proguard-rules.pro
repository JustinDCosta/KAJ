# Keep line numbers for crash reports. Capacitor has its own rules.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile

# Found by name in the manifest of the library
-if class androidx.credentials.CredentialManager
-keep class androidx.credentials.playservices.** { *; }
