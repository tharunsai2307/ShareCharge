@echo off
title Open ChargeShare in Android Studio
cd /d "%~dp0"

set "STUDIO_EXE=C:\Program Files\Android\Android Studio\bin\studio64.exe"
set "ANDROID_PROJECT=%~dp0apps\mobile\android"

if not exist "%ANDROID_PROJECT%\build.gradle" (
  echo Generating Android Studio project via Expo prebuild...
  pushd "%~dp0apps\mobile"
  call npx expo prebuild --platform android --no-install
  popd
)

if exist "%STUDIO_EXE%" (
  echo Opening %ANDROID_PROJECT% in Android Studio...
  start "" "%STUDIO_EXE%" "%ANDROID_PROJECT%"
) else (
  echo Android Studio not found at "%STUDIO_EXE%".
  echo Please open "%ANDROID_PROJECT%" manually in Android Studio.
  pause
)
