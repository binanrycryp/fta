@echo off
setlocal
set VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe
set VS=
if exist "%VSWHERE%" (
  for /f "usebackq delims=" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set VS=%%i
)
if not defined VS set VS=%ProgramFiles(x86)%\Microsoft Visual Studio\2022\BuildTools
if not exist "%VS%\VC\Auxiliary\Build\vcvars64.bat" (
  echo Could not find MSVC build tools.
  exit /b 1
)
call "%VS%\VC\Auxiliary\Build\vcvars64.bat" >nul
if not exist "..\bin" mkdir "..\bin"
cl /std:c++17 /O2 /EHsc /nologo /W3 main.cpp engine.cpp book.cpp analytics.cpp snapshot.cpp server.cpp /Fe:..\bin\orderflow.exe
if errorlevel 1 exit /b 1
echo Built ..\bin\orderflow.exe
